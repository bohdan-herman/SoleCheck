// Vite's `?raw` imports (the contract test reads docs/api.yaml as text inside workerd).
declare module '*?raw' {
  const content: string;
  export default content;
}
