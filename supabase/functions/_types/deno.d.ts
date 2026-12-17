// Just enough of Deno's globals for `tsc` to check the Edge Functions from Node (Deno itself ignores this file)
declare namespace Deno {
  function serve(handler: (req: Request) => Response | Promise<Response>): unknown
  function readTextFile(path: string | URL): Promise<string>
  const env: { get(key: string): string | undefined }
}
