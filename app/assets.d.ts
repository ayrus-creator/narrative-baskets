// Image assets imported as modules (Metro returns an asset id; tests a stub).
declare module '*.webp' {
  const asset: number
  export default asset
}
declare module '*.png' {
  const asset: number
  export default asset
}
