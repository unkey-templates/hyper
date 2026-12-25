/**
 * Compiles the demo for the browser. It runs as a macro, and macros cannot call `Bun.build`, so it
 * starts the CLI instead.
 */
export function bundleDemo(): string {
  const entry = `${import.meta.dir}/../client/demo.client.tsx`;
  const { success, stdout, stderr } = Bun.spawnSync([
    process.execPath,
    "build",
    entry,
    "--target=browser",
    "--production",
  ]);
  if (!success) throw new Error(`The demo script does not build:\n${stderr.toString()}`);
  return stdout.toString();
}
