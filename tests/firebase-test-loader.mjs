// Test-only adapter: the deployed app always imports the official CDN SDK.
export async function resolve(specifier, context, nextResolve) {
  const result = await nextResolve(specifier,context);
  if (result.url.endsWith('/js/sdk.js')) {
    const firestore = await nextResolve('firebase/firestore',{...context,parentURL:import.meta.url});
    const auth = await nextResolve('firebase/auth',{...context,parentURL:import.meta.url});
    return {url:'data:text/javascript,'+encodeURIComponent(`export * from ${JSON.stringify(firestore.url)}; export * from ${JSON.stringify(auth.url)};`),shortCircuit:true};
  }
  if (result.url.endsWith('/js/firebase-config.js')) return {url:'data:text/javascript,'+encodeURIComponent('export let db; export function useTestDatabase(value) { db = value; } export function getStaffCreatorAuth() { throw new Error("Staff Auth must be tested with an Auth service"); }'),shortCircuit:true};
  return result;
}
