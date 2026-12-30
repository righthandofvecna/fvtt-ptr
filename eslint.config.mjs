import js from "@eslint/js";

export default [
    {
        ignores: [
            "node_modules/**",
            "packs/**",
            "static/**",
            "import/**",
            "scripts/**",
            "css/**",
            "images/**",
            "src/tests/local/**",
        ],
    },
    {
        files: ["src/**/*.js"],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
        },
        rules: {
            ...js.configs.recommended.rules,
            "no-undef": "off",
            "no-unused-vars": ["warn", {
                argsIgnorePattern: "^_",
                varsIgnorePattern: "^_",
                caughtErrorsIgnorePattern: "^_",
            }],

            "no-dupe-args": "error",
            "no-duplicate-case": "error",
            "no-debugger": "error",
            "valid-typeof": "error",
            "no-self-assign": "error",
            "no-self-compare": "error",

            "no-dupe-class-members": "warn",
            "no-dupe-keys": "warn",
            "no-unreachable": "warn",
            "no-constant-condition": ["warn", { checkLoops: false }],
            "no-duplicate-imports": "warn",
            "no-var": "warn",
            "no-useless-catch": "warn",
            "no-else-return": "warn",
            "no-lonely-if": "warn",
            "no-unneeded-ternary": "warn",
            "no-useless-return": "warn",
            "indent": ["warn", 2, { SwitchCase: 1 }],
        },
    },
];
