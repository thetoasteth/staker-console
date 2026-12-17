import { sessionActive, startSession } from "./session";

let unmount: (() => void) | undefined;
if (await startSession(() => unmount?.())) {
  const [root, { default: App }] = await Promise.all([
    import("@/Root"),
    import("@/App"),
  ]);
  if (sessionActive()) {
    unmount = root.unmount;
    root.default(App);
  }
}
