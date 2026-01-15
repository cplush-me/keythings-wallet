import next from "eslint-config-next";

const config = [
  ...next,
  {
    files: ["src/app/docs/**/*.js"],
    rules: {
      "react/no-unescaped-entities": "off",
    },
  },
  {
    files: ["src/app/docs/toc/**/*.js"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
    },
  },
  {
    files: ["src/shared/ui/ThemeToggle.js"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
    },
  },
];

export default config;
