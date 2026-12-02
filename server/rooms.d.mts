export interface RoomClient {
  id: string;
  room?: string | null;
  send(obj: unknown): void;
}
export declare function makeCode(rand?: () => number): string;
export declare class RoomServer {
  constructor(opts?: { rand?: () => number; maxRooms?: number });
  rooms: Map<string, { code: string; players: RoomClient[]; quick: boolean }>;
  queue: RoomClient[];
  connect(client: RoomClient): void;
  message(client: RoomClient, msg: unknown): void;
  disconnect(client: RoomClient): void;
}
