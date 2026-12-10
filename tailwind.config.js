/** @type {import('tailwindcss').Config} */
module.exports = {
  // server/site.js writes the game rows, which aren't in docs/ until a game has been found.
  content: ["./docs/**/*.html", "./server/site.js"],
  theme: {
    extend: {
      // Dark purple palette (GOG-inspired, not GOG's own colours)
      colors: {
        gog: {
          header: "#17121f",
          bg: "#1f1929",
          panel: "#3b2f4d",
          ink: "#ebe5f2", // headings and titles
          text: "#bdb3cb", // body text
          muted: "#9a8fab",
          link: "#c39bff",
          buy: "#7a3fc4", // Subscribe button
        },
      },
    },
  },
  plugins: [],
};
