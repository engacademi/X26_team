export default {
  async rewrites() {
    // Model B's page takes precedence as soon as it is merged.
    return {
      beforeFiles: [],
      afterFiles: [],
      fallback: [{ source: "/", destination: "/rehearsal/index.html" }],
    };
  },
};
