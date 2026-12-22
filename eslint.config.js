const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  {
    ignores: ['node_modules/**', 'website/**', 'docs/screenshots/**']
  },
  js.configs.recommended,
  {
    files: [
      '*.js',
      'db/**/*.js',
      'infrastructure/**/*.js',
      'routes/**/*.js',
      'services/**/*.js',
      'security/**/*.js',
      'test/**/*.js'
    ],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'commonjs',
      globals: globals.node
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      'no-useless-catch': 'error',
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  },
  {
    files: ['db/adapter.js'],
    rules: {
      'no-unused-vars': 'off',
      'require-yield': 'off'
    }
  },
  {
    files: ['public/**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'script',
      globals: { ...globals.browser, CodeMirror: 'readonly' }
    },
    rules: {
      'no-unused-vars': 'error'
    }
  }
];
