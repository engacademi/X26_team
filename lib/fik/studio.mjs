import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  check,
  defaults,
  numberField,
  only,
  parameterNames,
  parameters,
  record,
  textField,
} from "./validation.mjs";
import { inspectStl } from "./mesh.mjs";

const milestones = ["accepted", "printing", "shipped", "delivered"];
export class Studio {
  constructor({ interval = 6500 } = {}) {
    this.interval = interval;
    this.bus = new EventEmitter();
    this.bus.setMaxListeners(0);
    this.events = [];
    this.seq = 0;
    this.files = new Map();
    this.state = {
      stage: "idle",
      revision: 0,
      brief: "",
      parameters: { ...defaults },
      build: null,
      artifact: null,
      approvedRevision: null,
      order: null,
      rfq: null,
    };
  }
  snapshot() {
    return structuredClone({ ...this.state, seq: this.seq });
  }
  emit(type, data) {
    const event = {
      seq: ++this.seq,
      revision: this.state.revision,
      timestamp: new Date().toISOString(),
      type,
      data: structuredClone(data),
    };
    this.events.push(event);
    if (this.events.length > 256) this.events.shift();
    this.bus.emit("event", event);
  }
  current(revision) {
    check(
      this.state.revision > 0 &&
        numberField(revision, "revision") === this.state.revision,
      "That revision is no longer current.",
      409,
    );
  }
  design(type, args) {
    const fresh = type === "design_object";
    only(args, [...parameterNames, ...(fresh ? ["brief"] : ["revision"])]);
    if (!fresh) {
      this.current(args.revision ?? this.state.revision);
      check(
        parameterNames.some((k) => Object.hasOwn(args, k)),
        "Choose a parameter to revise.",
      );
    }
    const brief = fresh
      ? textField(args.brief, "brief", 2000)
      : this.state.brief;
    const next = parameters(args, fresh ? defaults : this.state.parameters);
    Object.assign(this.state, {
      revision: this.state.revision + 1,
      stage: "building",
      parameters: next,
      brief,
      build: { status: "building", caption: "Waiting for the CAD canvas" },
      artifact: null,
      approvedRevision: null,
      order: null,
      rfq: null,
    });
    this.emit(fresh ? "design.requested" : "design.revised", {
      brief,
      parameters: next,
    });
    return this.snapshot();
  }
  report(input) {
    record(input);
    this.current(input.revision);
    const s = this.state;
    if (input.status === "step" || input.status === "failed") {
      check(s.stage === "building", "Build is already closed.", 409);
      const failed = input.status === "failed";
      s.build = {
        status: failed ? "failed" : "building",
        caption: textField(input.caption, "build caption"),
      };
      if (failed) s.stage = "failed";
      this.emit(failed ? "build.failed" : "build.step", s.build);
      return this.snapshot();
    }
    check(
      input.status === undefined || input.status === "completed",
      "Unknown build result.",
    );
    const file = input.stlBase64 ? inspectStl(input.stlBase64) : null;
    if (file && input.volumeMm3 !== undefined) {
      const cadVolume = numberField(input.volumeMm3, "CAD volume");
      check(
        cadVolume > 0 &&
          Math.abs(file.stats.volumeMm3 - cadVolume) <=
            Math.max(1, cadVolume * 0.005),
        "The exported mesh volume does not match the inspected CAD solid.",
        422,
      );
    }
    if (
      this.pendingFile?.revision === s.revision &&
      file?.sha256 === this.pendingFile.sha256
    )
      return this.snapshot();
    check(
      s.stage === "building" ||
        (s.stage === "review" && !this.pendingForCurrent()),
      "Build is already closed.",
      409,
    );
    const stats = file?.stats ?? {
      volumeMm3: numberField(input.volumeMm3, "volumeMm3"),
      boundsMm: input.boundsMm,
    };
    check(
      stats.volumeMm3 > 0 &&
        Array.isArray(stats.boundsMm) &&
        stats.boundsMm.length === 3 &&
        stats.boundsMm.every((n) => Number.isFinite(n) && n > 0),
      "Provide three positive bounds and a positive volume.",
    );
    if (file) this.pendingFile = { ...file, revision: s.revision };
    s.build = {
      status: "completed",
      caption: "Build complete",
      ...stats,
      hasStl: !!file,
    };
    s.stage = "review";
    this.emit("build.completed", s.build);
    return this.snapshot();
  }
  pendingForCurrent() {
    return this.pendingFile?.revision === this.state.revision;
  }
  approve(args) {
    only(args, ["revision"]);
    this.current(args.revision);
    const s = this.state;
    if (s.approvedRevision === s.revision) return this.snapshot();
    check(
      s.stage === "review" && this.pendingForCurrent(),
      "Wait for the browser to finish building and exporting this revision.",
      409,
    );
    const { sha256, bytes } = this.pendingFile;
    const key = randomUUID();
    const filename = "fik-stand-r" + s.revision + ".stl";
    this.files.set(key, { bytes, filename });
    s.artifact = {
      filename,
      sha256,
      size: bytes.length,
      url: "/api/artifacts/" + key,
    };
    s.approvedRevision = s.revision;
    s.stage = "approved";
    this.emit("design.approved", { revision: s.revision });
    this.emit("export.ready", s.artifact);
    return this.snapshot();
  }
  fabricate(args) {
    only(args, ["revision", "route", "quantity", "material", "ship_to"]);
    this.current(args.revision);
    const s = this.state;
    check(
      s.approvedRevision === s.revision,
      "Approve this revision before fabrication.",
      409,
    );
    const quantity = numberField(args.quantity, "quantity");
    check(
      Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 100,
      "Choose 1 to 100 units.",
    );
    const material = textField(args.material, "material", 80);
    const shipTo = textField(args.ship_to, "delivery destination", 240);
    check(
      ["3d_print", "manufacture"].includes(args.route),
      "Unknown fabrication route.",
    );
    const details = {
      revision: s.revision,
      quantity,
      material,
      shipTo,
      artifact: s.artifact,
    };
    if (args.route === "manufacture") {
      if (
        s.rfq &&
        [quantity, material, shipTo].every(
          (x, i) => x === [s.rfq.quantity, s.rfq.material, s.rfq.shipTo][i],
        )
      )
        return this.snapshot();
      s.rfq = {
        ...details,
        subject: "RFQ — Fik phone stand, revision " + s.revision,
        body: [
          "Please quote the attached phone stand STL.",
          "Design brief: " + s.brief,
          "Finish: plain, without engraving.",
          "Phone thickness: " +
            s.parameters.device_thickness_mm +
            " mm. Viewing angle: " +
            s.parameters.viewing_angle_deg +
            "°. Stand width: " +
            s.parameters.stand_width_mm +
            " mm.",
          "Material: " + material,
          "Quantity: " + quantity,
          "Deliver to: " + shipTo,
          "File: " + s.artifact.filename,
          "Please reply to the sender with price and lead time.",
        ].join("\n"),
      };
      if (!s.order) s.stage = "rfq";
      this.emit("rfq.drafted", s.rfq);
      return this.snapshot();
    }
    if (s.order) {
      check(
        s.order.quantity === quantity &&
          s.order.material === material &&
          s.order.shipTo === shipTo,
        "An order with different details already exists for this revision.",
        409,
      );
      return this.snapshot();
    }
    const rates = { PLA: 0.12, PETG: 0.16, ABS: 0.14 };
    const rate = rates[material.toUpperCase()];
    check(
      typeof rate === "number",
      "Simulated print materials are PLA, PETG and ABS.",
    );
    const unitCents = Math.ceil(100 * (3 + (s.build.volumeMm3 / 1000) * rate));
    const quote = {
      simulated: true,
      currency: "USD",
      unitCents,
      totalCents: quantity * unitCents + 500,
      shippingCents: 500,
    };
    s.order = {
      ...details,
      id: "FIK-" + randomUUID().slice(0, 8).toUpperCase(),
      quote,
      status: "accepted",
      timeline: [],
    };
    s.stage = "fulfillment";
    this.emit("quote.ready", quote);
    this.advance(s.order, 0);
    return this.snapshot();
  }
  advance(order, i) {
    if (this.state.order !== order) return;
    order.status = milestones[i];
    order.timeline.push({
      status: order.status,
      timestamp: new Date().toISOString(),
      source: "simulated",
    });
    this.emit("order.status", { id: order.id, ...order.timeline.at(-1) });
    if (i + 1 < milestones.length)
      setTimeout(() => this.advance(order, i + 1), this.interval).unref();
  }
  command(type, args) {
    record(args);
    switch (type) {
      case "design_object":
      case "revise_design":
        return this.design(type, args);
      case "approve_design":
        return this.approve(args);
      case "fabricate":
        return this.fabricate(args);
      case "get_status":
        only(args, []);
        return this.snapshot();
      default:
        check(false, "Unknown command.");
    }
  }
  async waitForBuild(revision, ms, signal) {
    if (
      this.state.revision !== revision ||
      this.state.stage !== "building" ||
      signal?.aborted
    )
      return;
    await new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.bus.off("event", changed);
        signal?.removeEventListener("abort", finish);
        resolve();
      };
      const changed = () => {
        if (this.state.revision !== revision || this.state.stage !== "building")
          finish();
      };
      const timer = setTimeout(finish, ms);
      this.bus.on("event", changed);
      signal?.addEventListener("abort", finish, { once: true });
    });
  }
}
export const studio = (globalThis.__fikDemoStudio ??= new Studio());
