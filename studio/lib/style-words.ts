import { COLORS, TEXT_MAX_CHARS } from "./recipes";

const NAMES = Object.keys(COLORS).sort((a, b) => b.length - a.length).map(n => n.replace(/ /g, "\\s+"));
const COLOR = new RegExp(`#[0-9a-f]{6}\\b|#[0-9a-f]{3}\\b|\\b(?:${NAMES.join("|")})\\b`, "i");
const TEXT_WORDS = /\b(text|letters?|lettering|label|writing|words?|font|name)\b/;
const BODY_WORDS = /\b(base|body|stand|badge|part|tag|background|rest|plate)\b/;

/**
 * Lettering and colour from a typed request, without an LLM:
 * "put TERMINAL X26 on it", "make the text red", "colour the base black and the lettering red",
 * "make it black with red text", "engrave it", "remove the text".
 */
export function styleArgs(input: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const lower = input.toLowerCase();
  let text = input.match(/["“”]([^"“”]{1,40})["“”]/)?.[1]
    ?? input.match(/\b(?:put|add|write|engrave|emboss|stamp)\s+(?:the\s+(?:text|words?|lettering)\s+)?(.+?)\s+(?:on|onto|to|into)\s+(?:it|this|that|the\s+\w+)\b/i)?.[1]
    ?? input.match(/\b(?:text|lettering|label|wording)\s+(?:to|that says|saying|reading)\s+(.+?)\s*[.!]?$/i)?.[1]
    ?? input.match(/\b(?:add|put|write)\s+(?:the\s+)?(?:text|lettering|words?|label)\s+(.+?)\s*[.!]?$/i)?.[1]
    ?? input.match(/^\s*(?:please\s+)?(?:add|put|write)\s+([A-Z0-9][A-Z0-9 .!&+'-]{1,30})\s*[.!]?\s*$/)?.[1];
  text = text?.trim();
  // "Change the text to red" asks for a colour, not the word red.
  if (text && COLOR.exec(text)?.[0].length === text.length) text = undefined;
  if (/\b(remove|delete|clear|drop|take off)\b.*\b(text|lettering|letters|label|writing)\b|\bno (text|lettering)\b/.test(lower)) args.text = "none";
  else if (text && text.length <= TEXT_MAX_CHARS + 16) args.text = text;
  if (/\bengrav|\bdeboss|\brecess/.test(lower)) args.text_style = "engraved";
  else if (/\b(raise|raised|emboss)/.test(lower)) args.text_style = "raised";
  const height = lower.match(/\b(?:text|letters?|lettering)\b[^.]*?(\d+(?:\.\d+)?)\s*(?:mm|millimet)/)?.[1];
  if (height) args.text_height_mm = Number(height);
  // Colours clause by clause, ignoring the lettering itself ("put RED TEAM on it" is text, not a colour).
  const rest = typeof args.text === "string" ? lower.replace(args.text.toLowerCase(), " ") : lower;
  if (/\b(x26|terminal|hackathon)\s+(colou?rs?|colou?r scheme|style|theme|look)\b/.test(rest)) {
    args.color = "x26 colours";
    return args;
  }
  const whole: string[] = [];
  for (const clause of rest.split(/\band\b|,|;|\bwith\b|\bbut\b/)) {
    const color = clause.match(COLOR)?.[0];
    if (!color) continue;
    const key = TEXT_WORDS.test(clause) ? "text_color" : BODY_WORDS.test(clause) ? "body_color" : "color";
    if (key === "color") whole.push(color.replace(/\s+/g, " "));
    else args[key] ??= color.replace(/\s+/g, " ");
  }
  // "Make it red and black": two colours with no parts named become a body and lettering pair.
  if (whole.length >= 2 && !args.body_color && !args.text_color) args.color = `${whole[0]} and ${whole[1]}`;
  else if (whole.length) args.color = whole[0];
  return args;
}
