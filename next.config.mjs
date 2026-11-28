export default {
  async rewrites() {
    // Keep the root URL stable for VoiceOS and the presenter.
    return {
      beforeFiles: [],
      afterFiles: [],
      fallback: [{ source: "/", destination: "/rehearsal/index.html" }],
    };
  },
};
