export type LatLon = { lat: number; lon: number };

/** A geocoded point. `postcode` is empty when the point came from GPS and no postcode was near. */
export type Place = LatLon & { postcode: string; area?: string; country?: string; label?: string };

/** An exact address or pinned spot inside a postcode, so directions go to the door rather than the postcode's middle. */
export type Spot = LatLon & {
  /** What the driver picked or typed, like "Unit 4, Park Lane" or "Back gate". */
  label: string;
  /** The postcode it was added for. If the job's postcode changes, the spot no longer applies. */
  postcode: string;
  /** True when it was dropped on the map rather than picked from the address list. */
  pinned?: boolean;
};

/** One EV charging stop on a job, with optional GPS check-in location. */
export type ChargeStop = {
  id: string;
  /** Epoch ms when charging started (editable if the driver plugged in earlier). */
  startAt: number;
  /** Epoch ms when charging ended. Undefined while a charge is still running. */
  endAt?: number;
  /** Where the driver checked in, from phone GPS. */
  at?: LatLon & { postcode?: string; area?: string };
  /** Optional short note, like charger name or battery percentage. */
  note?: string;
};

export type Job = {
  id: string;
  /** Job number from the sheet. May be empty for a job typed in by hand. */
  ref: string;
  collect: string;
  /** Where the car is going. On a carryover this is for a later day and may be empty. */
  deliver: string;
  /** The car goes home with the driver tonight and is delivered another day. */
  carryover: boolean;
  /** The exact collection address, when added. */
  collectAt?: Spot;
  /** The exact delivery address, when added. */
  deliverAt?: Spot;
  reg?: string;
  startTime?: string;
  liftFrom?: string;

  /* History and pay. Used for a plate driver's own jobs. */
  /** The day the job is planned for, as YYYY-MM-DD. */
  date?: string;
  /** Not set means still to do. */
  status?: 'done' | 'failed';
  /** When the job was marked done or failed, so the rest of the day can be planned from there. */
  settledAt?: number;
  inspection?: boolean;
  /** Miles printed on the job sheet. */
  sheetMiles?: number;
  /** Road miles the planner worked out. */
  roadMiles?: number;
  /** Miles the driver typed in, which win over the other two. */
  paidMiles?: number;
  /** The bonus offered on top of the move: for an aborted job, or for a failed job completed this time. */
  failedPay?: number;
  /** A job that failed before (another day or another driver) and was completed this time, so it is paid a bonus. */
  failedJob?: boolean;
  /** On an aborted job: when its VMO was submitted. Without one it is paid a week later. */
  vmoAt?: number;
  /** On an aborted job: the abort job number, either the job's own number or a new one the office gives. */
  abortRef?: string;
  /** Tolls paid on the job. They are claimed back as expenses, not added to the pay. */
  tolls?: import('./tolls').JobToll[];
  /** Tolls the planned road route crosses, by id, offered as one-tap adds. */
  routeTolls?: string[];
  /** Offered tolls the driver said they did not pay. */
  tollsSkipped?: string[];
  /** Any other amount, added to the pay. */
  extraPay?: number;
  /** EV charging stops recorded on this job. */
  charges?: ChargeStop[];
  /** Pay for EV charging on this job, when typed directly instead of using an hourly rate. */
  chargePay?: number;
  /** On a delivery added for an earlier carryover: that carryover's id. */
  carriedFrom?: string;
  /** On a carryover: the day its delivery was added, so it is not offered again. */
  deliveredOn?: string;
  /** The rates in force when the job was marked done or failed, so later rate changes do not rewrite it. */
  rates?: import('./pay').Rates;
};

export type Coords = [number, number][]; // [lon, lat]

export type TransitMode = 'WALK' | 'BUS' | 'RAIL' | 'METRO' | 'TRAM' | 'FERRY' | 'OTHER';

export type TransitPart = {
  mode: TransitMode;
  label: string;
  from: string;
  to: string;
  start: number;
  end: number;
  headsign?: string;
  coords: Coords;
};

/** One way to get between jobs by bus, train or on foot. Map lines are left off to keep saved plans small. */
export type TripOption = { key: string; start: number; end: number; parts: TransitPart[] };

export type LegKind = 'job' | 'lift' | 'transit' | 'unknown';

export type Leg = {
  id: string;
  kind: LegKind;
  /** Set on job legs. */
  jobId?: string;
  jobNo?: number;
  carryover?: boolean;
  from: Place;
  to: Place;
  /** True when this leg ends at the driver's home. */
  toHome?: boolean;
  start: number;
  end: number;
  miles: number;
  mins: number;
  coords: Coords;
  parts?: TransitPart[];
  /** On a bus or train leg: every trip found, first to arrive first. The one in the plan has `key === choice`. */
  options?: TripOption[];
  /** The trip in the plan. */
  choice?: string;
  /** How long the same gap takes by road, for a taxi or a lift. */
  driveMins?: number;
  /** The longest walk to or from a stop that the search allowed, in minutes. */
  walkMin?: number;
  /** What a public transport leg is likely to cost. */
  fare?: import('./fares').FareEstimate;
  /** On a carryover: road miles from collection to the real delivery address, which is what the job is paid on. */
  payMiles?: number;
};

export type DriverPlan = {
  mode: 'solo' | 'lift';
  order: string[];
  legs: Leg[];
  leave: number;
  finish: number;
  jobMiles: number;
  jobMins: number;
  /** Time spent getting between jobs (lift car, or bus, train and foot). */
  gapMins: number;
  /** Road miles between jobs. Only meaningful in lift mode. */
  gapMiles: number;
  ordersChecked: number;
  warnings: string[];
  /** Likely cost of the day's public transport. Solo mode only. */
  fare?: import('./fares').FareEstimate;
};

export type TeamDriver = {
  id: string;
  callSign: string;
  name: string;
  jobs: Job[];
  /** True when the driver makes their own way home after their last job, so the lift car does not pick them up. */
  ownWayHome?: boolean;
};

export type LiftStopKind = 'start' | 'drop' | 'pick' | 'end';

export type LiftStop = {
  id: string;
  kind: LiftStopKind;
  driverId?: string;
  jobId?: string;
  place: Place;
  arrive: number;
  depart: number;
  /** Minutes the lift car waits here for the driver to arrive. */
  carWaitMin: number;
  /** Minutes the driver waited here for the lift car. */
  driverWaitMin: number;
  /** Driver ids in the car when it leaves this stop. */
  onBoard: string[];
  /** Road leg from the previous stop to this one. */
  miles: number;
  mins: number;
  coords: Coords;
};

export type LaneSegment = {
  kind: 'car' | 'job' | 'wait' | 'handover';
  start: number;
  end: number;
  jobId?: string;
};

export type LaneJob = {
  jobId: string;
  jobNo: number;
  carryover: boolean;
  from: Place;
  to: Place | null;
  droppedAt: number;
  setOffAt: number;
  arriveAt: number;
  readyAt: number;
  pickedAt: number | null;
  /** True for the last job of a driver who makes their own way home from the delivery. */
  ownWay: boolean;
  miles: number;
  mins: number;
  coords: Coords;
};

export type DriverLane = {
  driverId: string;
  segments: LaneSegment[];
  jobs: LaneJob[];
  /** When this driver's part in the lift run ends. */
  finish: number;
  waitMin: number;
};

export type LiftPlan = {
  stops: LiftStop[];
  lanes: DriverLane[];
  leave: number;
  finish: number;
  carMiles: number;
  carDriveMins: number;
  carWaitMin: number;
  driverWaitMin: number;
  /** False when the search was cut short, so the run is good but not proven shortest. */
  proven: boolean;
  warnings: string[];
};
