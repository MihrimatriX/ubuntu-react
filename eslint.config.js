import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat["recommended-latest"],
  {
    // These rules prepare code for the React Compiler, which this app does not use. They reject patterns that are fine
    // without it: "latest value" refs, Date.now() in a clock, and resetting state when a prop or the store changes.
    rules: {
      "react-hooks/refs": "off",
      "react-hooks/purity": "off",
      "react-hooks/immutability": "off",
      "react-hooks/set-state-in-effect": "off",
      "no-control-regex": "off", // the terminal parses control characters on purpose
    },
  },
  prettier,
);
