import Peer, { DataConnection } from 'peerjs';
import type { NetPacket, OnlineRole, OnlineSubMode } from './types';

const PEER_ID_PREFIX = 'office-fighter-ii-';
// Excludes confusing characters O, 0, I, 1
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CONNECT_TIMEOUT_MS = 12000;
const PING_INTERVAL_MS = 2000;

export const P2P_ERROR_MESSAGE =
  'FALHA NA CONEXAO P2P — SE ESTIVER NO WI-FI DA EMPRESA, LIGUE O ROTEADOR (HOTSPOT) DE UM DOS CELULARES!';

const PEER_CONFIG = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
    ],
  },
};

export type NetworkStatus =
  | 'idle'
  | 'creating'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'disconnected';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    const idx = Math.floor(Math.random() * ROOM_ALPHABET.length);
    code += ROOM_ALPHABET[idx];
  }
  return code;
}

export function sanitizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}

type PacketListener = (pkt: NetPacket) => void;
type StatusListener = (status: NetworkStatus, errorMessage: string | null) => void;
type PingListener = (pingMs: number) => void;
type DisconnectListener = () => void;

export class NetworkManager {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;

  public role: OnlineRole | null = null;
  public roomCode = '';
  public subMode: OnlineSubMode = 'PVP';
  public status: NetworkStatus = 'idle';
  public errorMessage: string | null = null;
  public pingMs: number | null = null;

  private connectTimer: number | null = null;
  private pingInterval: number | null = null;
  private wasConnected = false;
  private intentionalClose = false;
  private createAttempt = 0;

  private packetListeners = new Set<PacketListener>();
  private statusListeners = new Set<StatusListener>();
  private pingListeners = new Set<PingListener>();
  private disconnectListeners = new Set<DisconnectListener>();

  public onPacket(fn: PacketListener): () => void {
    this.packetListeners.add(fn);
    return () => {
      this.packetListeners.delete(fn);
    };
  }

  public onStatus(fn: StatusListener): () => void {
    this.statusListeners.add(fn);
    return () => {
      this.statusListeners.delete(fn);
    };
  }

  public onPing(fn: PingListener): () => void {
    this.pingListeners.add(fn);
    return () => {
      this.pingListeners.delete(fn);
    };
  }

  public onOpponentDisconnect(fn: DisconnectListener): () => void {
    this.disconnectListeners.add(fn);
    return () => {
      this.disconnectListeners.delete(fn);
    };
  }

  private setStatus(status: NetworkStatus, errorMessage: string | null = null): void {
    this.status = status;
    this.errorMessage = errorMessage;
    for (const fn of this.statusListeners) {
      fn(status, errorMessage);
    }
  }

  private clearTimers(): void {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  public setSubMode(mode: OnlineSubMode): void {
    this.subMode = mode;
    if (this.role === 'host' && this.isConnected()) {
      this.send({ type: 'room_info', mode });
    }
  }

  public isConnected(): boolean {
    return this.status === 'connected' && Boolean(this.conn && this.conn.open);
  }

  public createRoom(subMode: OnlineSubMode): void {
    this.teardownPeerOnly();
    this.intentionalClose = false;
    this.wasConnected = false;
    this.role = 'host';
    this.subMode = subMode;
    this.pingMs = null;
    this.createAttempt = 0;
    this.openHostPeer();
  }

  private openHostPeer(): void {
    this.createAttempt += 1;
    const code = generateRoomCode();
    this.roomCode = code;
    this.setStatus('creating', null);

    const peerId = `${PEER_ID_PREFIX}${code}`;
    let peer: Peer;
    try {
      peer = new Peer(peerId, PEER_CONFIG);
    } catch {
      this.setStatus('error', P2P_ERROR_MESSAGE);
      return;
    }
    this.peer = peer;

    this.connectTimer = window.setTimeout(() => {
      if (this.status === 'creating') {
        this.teardownPeerOnly();
        this.setStatus('error', P2P_ERROR_MESSAGE);
      }
    }, CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      if (this.connectTimer !== null) {
        window.clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.setStatus('waiting', null);
    });

    peer.on('connection', (incoming) => {
      if (this.peer !== peer) return;
      // Only allow one challenger at a time
      if (this.conn && this.conn.open) {
        incoming.close();
        return;
      }
      this.bindConnection(incoming);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err?.type === 'unavailable-id' && this.createAttempt < 4) {
        this.teardownPeerOnly();
        this.openHostPeer();
        return;
      }
      if (!this.wasConnected) {
        this.teardownPeerOnly();
        this.setStatus('error', P2P_ERROR_MESSAGE);
      }
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer || this.intentionalClose) return;
      if (!this.wasConnected && this.status === 'waiting') {
        try {
          peer.reconnect();
        } catch {
          // ignore
        }
      }
    });
  }

  public joinRoom(rawCode: string): void {
    const code = sanitizeRoomCode(rawCode);
    if (code.length !== 4) {
      this.setStatus('error', 'DIGITE UM CODIGO VALIDO DE 4 CARACTERES!');
      return;
    }

    this.teardownPeerOnly();
    this.intentionalClose = false;
    this.wasConnected = false;
    this.role = 'guest';
    this.roomCode = code;
    this.pingMs = null;
    this.setStatus('connecting', null);

    let peer: Peer;
    try {
      peer = new Peer(PEER_CONFIG);
    } catch {
      this.setStatus('error', P2P_ERROR_MESSAGE);
      return;
    }
    this.peer = peer;

    this.connectTimer = window.setTimeout(() => {
      if (this.status === 'connecting') {
        this.teardownPeerOnly();
        this.setStatus('error', P2P_ERROR_MESSAGE);
      }
    }, CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const targetId = `${PEER_ID_PREFIX}${code}`;
      const conn = peer.connect(targetId, {
        reliable: true,
        serialization: 'json',
      });
      this.bindConnection(conn);
    });

    peer.on('error', () => {
      if (this.peer !== peer) return;
      if (!this.wasConnected) {
        this.teardownPeerOnly();
        this.setStatus('error', P2P_ERROR_MESSAGE);
      } else if (!this.intentionalClose) {
        this.handleRemoteDrop();
      }
    });
  }

  private bindConnection(conn: DataConnection): void {
    this.conn = conn;

    const onOpen = () => {
      if (this.conn !== conn) return;
      if (this.connectTimer !== null) {
        window.clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.wasConnected = true;
      this.setStatus('connected', null);

      // Host immediately informs Guest of room sub-mode (PVP vs BONUS_2P)
      if (this.role === 'host') {
        this.send({ type: 'room_info', mode: this.subMode });
      }

      // Start lightweight 2s ping/pong loop
      this.startPingLoop();
    };

    if (conn.open) {
      onOpen();
    } else {
      conn.on('open', onOpen);
    }

    conn.on('data', (raw) => {
      if (this.conn !== conn) return;
      const pkt = raw as NetPacket;
      if (!pkt || typeof pkt !== 'object' || typeof pkt.type !== 'string') {
        return;
      }

      if (pkt.type === 'ping') {
        this.send({ type: 'pong', t: pkt.t });
        return;
      }

      if (pkt.type === 'pong') {
        const rtt = Math.max(1, Math.round(performance.now() - pkt.t));
        this.pingMs = rtt;
        for (const fn of this.pingListeners) {
          fn(rtt);
        }
        return;
      }

      if (pkt.type === 'room_info') {
        this.subMode = pkt.mode;
      }

      if (pkt.type === 'leave') {
        this.handleRemoteDrop();
        return;
      }

      for (const fn of this.packetListeners) {
        fn(pkt);
      }
    });

    conn.on('close', () => {
      if (this.conn !== conn || this.intentionalClose) return;
      if (this.wasConnected) {
        this.handleRemoteDrop();
      } else {
        this.teardownPeerOnly();
        this.setStatus('error', P2P_ERROR_MESSAGE);
      }
    });

    conn.on('error', () => {
      if (this.conn !== conn || this.intentionalClose) return;
      if (this.wasConnected) {
        this.handleRemoteDrop();
      } else {
        this.teardownPeerOnly();
        this.setStatus('error', P2P_ERROR_MESSAGE);
      }
    });
  }

  private startPingLoop(): void {
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
    }
    const sendPing = () => {
      if (this.isConnected()) {
        this.send({ type: 'ping', t: performance.now() });
      }
    };
    // Initial ping right after connection opens, then every 2s
    window.setTimeout(sendPing, 250);
    this.pingInterval = window.setInterval(sendPing, PING_INTERVAL_MS);
  }

  private handleRemoteDrop(): void {
    if (this.status === 'disconnected') return;
    this.teardownPeerOnly();
    this.setStatus('disconnected', 'OPONENTE DESCONECTADO');
    for (const fn of this.disconnectListeners) {
      fn();
    }
  }

  public send(packet: NetPacket): void {
    if (!this.conn || !this.conn.open) return;
    try {
      this.conn.send(packet);
    } catch {
      // ignore transient send errors
    }
  }

  private teardownPeerOnly(): void {
    this.clearTimers();
    const oldConn = this.conn;
    this.conn = null;
    if (oldConn) {
      try {
        oldConn.close();
      } catch {
        // ignore
      }
    }
    const oldPeer = this.peer;
    this.peer = null;
    if (oldPeer) {
      try {
        oldPeer.destroy();
      } catch {
        // ignore
      }
    }
  }

  public disconnect(): void {
    this.intentionalClose = true;
    if (this.conn && this.conn.open) {
      try {
        this.conn.send({ type: 'leave' } as NetPacket);
      } catch {
        // ignore
      }
    }
    this.teardownPeerOnly();
    this.role = null;
    this.roomCode = '';
    this.pingMs = null;
    this.wasConnected = false;
    this.setStatus('idle', null);
  }

  public destroy(): void {
    this.disconnect();
    this.packetListeners.clear();
    this.statusListeners.clear();
    this.pingListeners.clear();
    this.disconnectListeners.clear();
  }
}
