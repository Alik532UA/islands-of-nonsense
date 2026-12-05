import prettier from 'eslint-config-prettier';
import path from 'node:path';
import { includeIgnoreFile } from '@eslint/compat';
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore');

export default defineConfig(
	includeIgnoreFile(gitignorePath),
	{
		ignores: ['build/**', '.svelte-kit/**', 'reference/**', 'dist/**', 'node_modules/**']
	},
	js.configs.recommended,
	ts.configs.recommended,
	svelte.configs.recommended,
	prettier,
	svelte.configs.prettier,
	{
		languageOptions: {
			globals: {
				...globals.browser,
				...globals.node,
				__APP_VERSION__: 'readonly'
			}
		},
		rules: {
			'no-undef': 'off'
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts', '**/*.ts'],
		languageOptions: {
			parserOptions: {
				extraFileExtensions: ['.svelte'],
				parser: ts.parser
			}
		}
	},
	{
		rules: {
			'svelte/no-navigation-without-resolve': 'off',
			'svelte/no-at-html-tags': 'off',
			'svelte/prefer-svelte-reactivity': 'off',
			'svelte/require-each-key': 'off',
			'@typescript-eslint/no-explicit-any': 'error',
			'@typescript-eslint/no-unused-vars': [
				'error',
				{
					argsIgnorePattern: '^_',
					varsIgnorePattern: '^_'
				}
			]
		}
	},
	{
		files: ['src/**/*.{ts,js,svelte}'],
		rules: {
			'no-console': 'error'
		}
	},
	{
		files: [
			'src/lib/services/logService.svelte.ts',
			'src/lib/services/storage.ts',
			'src/**/*.{test,spec}.ts'
		],
		rules: {
			'no-console': 'off'
		}
	},
	{
		files: ['src/**/*.{ts,js,svelte}'],
		ignores: ['src/**/*.{test,spec}.ts'],
		rules: {
			'no-restricted-globals': [
				'error',
				{ name: 'localStorage', message: 'Use the namespaced facade from $lib/services/storage.' },
				{ name: 'sessionStorage', message: 'Use the namespaced facade from $lib/services/storage.' }
			],
			'no-restricted-properties': [
				'error',
				{
					object: 'window',
					property: 'localStorage',
					message: 'Use the namespaced storage facade.'
				},
				{
					object: 'window',
					property: 'sessionStorage',
					message: 'Use the namespaced storage facade.'
				},
				{
					object: 'globalThis',
					property: 'localStorage',
					message: 'Use the namespaced storage facade.'
				},
				{
					object: 'globalThis',
					property: 'sessionStorage',
					message: 'Use the namespaced storage facade.'
				},
				{ object: 'self', property: 'localStorage', message: 'Use the namespaced storage facade.' },
				{
					object: 'self',
					property: 'sessionStorage',
					message: 'Use the namespaced storage facade.'
				}
			]
		}
	},
	{
		files: ['src/lib/services/storage.ts'],
		rules: {
			'no-restricted-globals': 'off',
			'no-restricted-properties': 'off'
		}
	}
);
