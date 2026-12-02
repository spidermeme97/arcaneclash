export interface RoomClient {
  id: string;
  room?: string | null;
  party?: string | null;
  seat?: number;
  send(obj: unknown): void;
}
export declare const MAX_SEATS: number;
export declare function makeCode(rand?: () => number): string;
export declare class RoomServer {
  constructor(opts?: { rand?: () => number; maxRooms?: number });
  rooms: Map<string, { code: string; players: RoomClient[]; quick: boolean }>;
  queue: RoomClient[];
  parties: Map<string, { code: string; max: number; seats: Array<RoomClient | null> }>;
  connect(client: RoomClient): void;
  message(client: RoomClient, msg: unknown): void;
  disconnect(client: RoomClient): void;
}
