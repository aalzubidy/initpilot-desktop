// Thin accessor for the preload bridge. Keeping it in one place makes screens
// testable and decouples them from the global.
export const ip = () => window.initpilot
