declare module "@0x62/jsbsim-wasm/wasm/module" {
  import type { JSBSimModuleFactory } from "@0x62/jsbsim-wasm";
  const factory: JSBSimModuleFactory;
  export default factory;
}
declare module "@0x62/jsbsim-wasm/wasm/binary?url" {
  const url: string;
  export default url;
}
