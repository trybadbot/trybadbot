// @types/node is pinned at 14.x here — four majors behind the Node this service runs on — so it
// carries no declaration for the built-in test runner. Bumping it would re-typecheck the entire
// codebase against a different lib, so this declares only the surface tests/ actually uses.
declare module "node:test" {
  type TestFn = () => void | Promise<void>;

  export function test(name: string, fn: TestFn): Promise<void>;
  export function describe(name: string, fn: () => void): void;
  export function it(name: string, fn: TestFn): void;
}
