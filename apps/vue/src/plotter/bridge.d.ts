// Generated from the Go Desktop binding. Update from the repository root with
// go -C apps/go test -tags dev,desktop ./cmd/plottery -run TestBridgeContract -update-bridge
export interface PlotterPort {
  name: string
  usb: boolean
  ch340: boolean
}
export interface PlotterStatus {
  port: string
  phase: string
  message: string
  busy: boolean
  bound: boolean
  down: boolean
  run: number
  simulated: boolean
  operationLog: string
  returning: boolean
  turnPage: boolean
  checked: boolean
  liftReady: boolean
  liftTrial: number
  jobDigest: string
  x: number
  y: number
  page: number
  pages: number
  singlePage: boolean
  face: string
  pausePending: boolean
  paused: boolean
  elapsedSeconds: number
  reminder: boolean
  sent: number
  strokes: number
  acceptedMoves: number
  totalMoves: number
}
export interface ClipboardImage {
  name: string
  type: string
  data: string
}
export interface Desktop {
  AcknowledgePage(run: number): Promise<void>
  CheckStart(job: string): Promise<void>
  ClipboardImage(): Promise<ClipboardImage | null>
  Connect(port: string, settingsPort: string): Promise<void>
  Manual(request: string): Promise<void>
  PaperContact(port: string, face: string): Promise<number>
  Park(edge: string, depth: number): Promise<void>
  Ports(): Promise<PlotterPort[]>
  PrintPageAtSpeed(job: string, speed: 'standard' | 'fast'): Promise<void>
  ProbePaperContact(probe: string, distance: number): Promise<void>
  ProbePenLift(lift: number): Promise<void>
  SaveFile(name: string, encoded: string): Promise<boolean>
  SavePaperContact(port: string, face: string, distance: number): Promise<void>
  SavePenLift(lift: number): Promise<void>
  SavedPlotterPorts(): Promise<string[]>
  SetPaused(run: number, pause: boolean): Promise<void>
  Status(): Promise<PlotterStatus>
  Stop(): Promise<void>
  TakeBrowserPrint(): Promise<string>
}
