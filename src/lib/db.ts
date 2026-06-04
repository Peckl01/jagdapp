import Dexie, { Table } from 'dexie';

export interface Position {
  id?: string;
  name: string;
  symbol: string;
  lat: number;
  lng: number;
  notiz?: string;
  createdAt: Date;
}

class JagdDB extends Dexie {
  positions!: Table<Position>;

  constructor() {
    super('JagdDB');
    this.version(1).stores({
      positions: '++id, name, symbol, lat, lng, createdAt',
    });
  }
}

export const db = new JagdDB();