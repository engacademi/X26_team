export default {
  async rewrites() {
    // Keep the root URL stable for VoiceOS and the presenter.
    return {
      beforeFiles: process.env.FIK_HOSTED === "1"
        ? [{ source: "/health", destination: "http://127.0.0.1:8119/health" }]
        : [],
      afterFiles: [],
      fallback: [{ source: "/", destination: "/rehearsal/index.html" }],
    };
  },
};
