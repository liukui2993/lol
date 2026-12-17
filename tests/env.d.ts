declare module 'node:fs' {
  export function existsSync(path: string): boolean;
  export function readFileSync(path: string): { byteLength: number; subarray(start: number, end: number): { toString(enc: string): string } };
}
declare module 'node:path' {
  export function resolve(...paths: string[]): string;
  export function join(...paths: string[]): string;
}
declare const process: { cwd(): string };
