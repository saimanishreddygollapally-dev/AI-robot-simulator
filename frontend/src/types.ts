export interface RobotState {
  id: number; x: number; y: number; angle: number;
  battery: number; status: string; order_id: number | null;
  path: [number, number][];
}
export interface OrderState {
  id: number; pickup: [number, number]; delivery: [number, number];
  status: string; assigned: number | null; wait_ticks: number;
}
export interface Metrics {
  tick: number; sim_seconds: number; delivered: number; queued: number;
  in_progress: number; avg_delivery_s: number; throughput_per_min: number;
  total_distance: number; avg_distance_per_robot: number; utilization: number;
  collisions_prevented: number; collisions_actual: number;
  deadlocks_recovered: number;
}
export interface SimState {
  tick: number; running: boolean; scheduler: string; seed: number;
  metrics: Metrics; robots: RobotState[]; orders: OrderState[];
  log: { tick: number; kind: string; msg: string }[];
}
export interface WorldInfo {
  w: number; h: number;
  cells_rle: [number, number][][];
  pickups: [number, number][]; deliveries: [number, number][];
  chargers: [number, number][]; tps: number;
}
export interface BenchResult {
  config: { seed: number; robot_count: number; order_rate: number; duration_s: number; ticks_per_policy: number };
  fcfs: Metrics & { policy: string };
  nearest: Metrics & { policy: string };
  comparison: Record<string, number>;
}
