// workerd treats every named export in the entry module as a public entry point.
// Only expose the fetch and scheduled handlers, not the constants or test factory.
export { default } from './index.ts';
