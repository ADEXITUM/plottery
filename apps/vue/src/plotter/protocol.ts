export interface PlotterStatus {
  port: string
  phase: string
  message: string
  busy: boolean
  bound: boolean
  down: boolean
  run: number
  spread?: {leftDigest:string;rightDigest:string;leftPage:number;leftParked:boolean;leftSeconds:number}
  simulated: boolean
  operationLog: string
  returning: boolean
  turnPage: boolean
  checked: boolean
  candidate?: boolean
  circleReady?: boolean
  circleDone?: boolean
  liftReady: boolean
  liftMm: number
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
export interface PlotterCommands {
  AcknowledgePage(run: number): Promise<void>
  CheckStart(job: string): Promise<void>
  connectSimulator(): Promise<void>
  connectUSB(width: number, height: number): Promise<void>
  Manual(request: string): Promise<void>
  PaperContact(port: string, face: string): Promise<number>
  ApproachMark(edge: string, depth: number): Promise<void>
  Park(edge: string, depth: number): Promise<void>
  PrintSpread(left:string,right:string,speed:'standard'|'fast'):Promise<void>
  PrintPageAtSpeed(job: string, speed: 'standard' | 'fast'): Promise<void>
  FitPen(probe: string, step:'mount'|'detach'|'fitted'): Promise<void>
  ProbePaperContact(probe: string, distance: number): Promise<void>
  PreparePaperContact(probe: string): Promise<void>
  ProbePenLift(lift: number): Promise<void>
  SavePaperContact(port: string, face: string, distance: number): Promise<void>
  SavePenLift(lift: number): Promise<void>
  SetPaused(run: number, pause: boolean): Promise<void>
  Status(): Promise<PlotterStatus>
  Stop(): Promise<void>
}
