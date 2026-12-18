/**
 * Ambient declarations for the Node built-ins the optional server uses.
 *
 * The repository carries no `@types/node` and this work must not add a dependency, so the
 * handful of globals the server touches are declared here with the shapes it actually relies
 * on. This file is not part of the app's tsconfig: `src/` never sees it. It exists so that
 *
 *   npx tsc --noEmit --module nodenext --moduleResolution nodenext --target es2022 \
 *     --lib es2022,dom --allowImportingTsExtensions --strict server/index.ts
 *
 * checks the server's own logic instead of failing on every `process` reference. The
 * declarations are deliberately narrow: if the server starts using a new Node API, this file
 * has to grow, which keeps the surface visible.
 */

declare namespace NodeJS {
  type ErrnoException = Error & { code?: string; errno?: number; syscall?: string; path?: string };
}

interface NodeEnv {
  [key: string]: string | undefined;
}

interface WriteStreamLike {
  write(chunk: string): boolean;
}

interface ProcessLike {
  env: NodeEnv;
  argv: string[];
  exit(code?: number): never;
  stdout: WriteStreamLike;
  stderr: WriteStreamLike;
  on(event: string, listener: (...args: unknown[]) => void): void;
  loadEnvFile(path?: string): void;
  cwd(): string;
}

declare const process: ProcessLike;

interface BufferLike {
  length: number;
  toString(encoding?: string): string;
}
interface BufferConstructor {
  from(input: string | ArrayBuffer | Uint8Array, encoding?: string): BufferLike;
  byteLength(input: string, encoding?: string): number;
  concat(list: BufferLike[], totalLength?: number): BufferLike;
}
declare const Buffer: BufferConstructor;
/** `Buffer` as a type name, which http's chunk callbacks use. */
type Buffer = BufferLike;

declare module "node:http" {
  import type { Readable, Writable } from "node:stream";

  export type IncomingHttpHeaders = Record<string, string | string[] | undefined>;

  export interface IncomingMessage extends Readable {
    method?: string;
    url?: string;
    headers: IncomingHttpHeaders;
    on(event: "data", listener: (chunk: BufferLike & Uint8Array) => void): this;
    on(event: "end", listener: () => void): this;
    on(event: "error", listener: (error: Error) => void): this;
    resume(): void;
    destroy(): void;
  }

  export interface OutgoingHttpHeaders {
    [header: string]: number | string | string[] | undefined;
  }

  export interface ServerResponse extends Writable {
    statusCode: number;
    headersSent: boolean;
    writableEnded: boolean;
    setHeader(name: string, value: number | string | readonly string[]): this;
    end(callback?: () => void): this;
    end(chunk: string, callback?: () => void): this;
  }

  export interface Server {
    listen(port: number, host?: string, callback?: () => void): this;
    listen(port: number, callback?: () => void): this;
    close(callback?: (error?: Error) => void): this;
    on(event: "error", listener: (error: NodeJS.ErrnoException) => void): this;
  }

  export function createServer(requestListener: (req: IncomingMessage, res: ServerResponse) => void): Server;
}

declare module "node:stream" {
  export interface Readable {
    on(event: string, listener: (...args: never[]) => void): void;
  }
  export interface Writable {
    on(event: string, listener: (...args: never[]) => void): void;
    end(): void;
  }
}

declare module "node:crypto" {
  export function randomUUID(): string;
}

declare module "node:fs" {
  export function existsSync(path: string): boolean;
  export const readFileSync: (path: string, encoding: "utf8") => string;
  export function statSync(path: string): { isFile(): boolean; size: number };
  export function createReadStream(path: string): {
    on(event: "error", listener: (error: Error) => void): void;
    pipe(destination: import("node:http").ServerResponse): void;
  };
}

declare module "node:path" {
  const path: {
    join(...parts: string[]): string;
    dirname(value: string): string;
    relative(from: string, to: string): string;
    normalize(value: string): string;
    resolve(...parts: string[]): string;
    extname(value: string): string;
    sep: string;
  };
  export default path;
}

declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}

interface TimeoutLike {
  unref: () => void;
  ref: () => void;
}

declare function setTimeout(handler: () => void, timeout?: number): TimeoutLike;
declare function clearTimeout(handle: TimeoutLike): void;
