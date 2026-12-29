// The page's list of modules as the page's files import it: the two modules Vite makes from the server's own list as
// it compiles them (server/moduleList.ts), which have no file of their own for TypeScript to read. The files that
// import them name this one themselves, so whoever compiles them, a module's own type check among them, has it.

declare module "virtual:life-archive/module-viewers" {
  /** Each installed module's page half (its viewer.tsx's default export), by the module's id, behind a function that loads it. */
  export const viewers: Readonly<Record<string, () => Promise<import("../sdk/viewer.ts").ViewerDefinition>>>;
}

declare module "virtual:life-archive/module-demos" {
  /** Each installed module's half of the static demo (its demo.ts's default export), by the module's id. */
  export const demos: Readonly<Record<string, import("../sdk/demo.ts").ModuleDemo>>;
}
