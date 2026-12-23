type SerialNavigator=Navigator & {serial?:{requestPort():Promise<unknown>}}
export const serial=()=> (navigator as SerialNavigator).serial
export function usbSupported(){
  return !!(window.isSecureContext&&serial()?.requestPort&&navigator.locks)
}
