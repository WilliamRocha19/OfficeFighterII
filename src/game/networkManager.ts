import Peer, { DataConnection } from 'peerjs';
import type { NetPacket, OnlineRole, OnlineSubMode } from './types';

const PEER_ID_PREFIX = 'office-fighter-ii-pvp-';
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
  const num = Math.floor(Math.random() * 10000);
  return String(num).padStart(4, '0');
}

export function sanitizeRoomCode(raw: string): string {
  return raw.replace(/[^0-9]/g, '').slice(0, 4);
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
      this.setStatus('error', 'DIGITE UM CODIGO VALIDO DE 4 DIGITOS!');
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

/* ============================================================================
 * MULTI-CLIENT FREE-FOR-ALL P2P MANAGER (HOST P1 + UP TO 7 GUESTS P2..P8)
 * ========================================================================== */

const FFA_PEER_ID_PREFIX = 'office-fighter-ii-ffa-';
export const FFA_P2P_ERROR_MESSAGE =
  'FALHA NA CONEXAO P2P — USE O ROTEADOR (HOTSPOT) DE UM DOS CELULARES!';

export type FfaNetworkStatus =
  | 'idle'
  | 'creating'
  | 'open'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'disconnected';

type FfaPacketListener = (pkt: import('./types').FfaNetPacket, fromSlotId: number) => void;
type FfaStatusListener = (status: FfaNetworkStatus, errorMessage: string | null) => void;
type FfaLobbyListener = (info: {
  roomCode: string;
  mySlotId: number;
  totalPlayers: number;
  humanSlots: number[];
  cpuDifficulty: import('./types').CpuDifficulty;
  roomLocked: boolean;
}) => void;
type FfaPingListener = (pingMs: number) => void;
type FfaGuestDropListener = (slotId: number) => void;
type FfaHostDropListener = () => void;

export class FfaNetworkManager {
  private peer: Peer | null = null;
  private guests = new Map<number, DataConnection>();
  private hostConn: DataConnection | null = null;

  public role: OnlineRole | null = null;
  public roomCode = '';
  public mySlotId = 1;
  public totalPlayers = 6;
  public humanSlots: number[] = [1];
  public cpuDifficulty: import('./types').CpuDifficulty = 'medio';
  public roomLocked = false;
  public status: FfaNetworkStatus = 'idle';
  public errorMessage: string | null = null;
  public pingMs: number | null = null;

  private connectTimer: number | null = null;
  private pingInterval: number | null = null;
  private wasConnected = false;
  private intentionalClose = false;
  private rejectedReason: string | null = null;
  private createAttempt = 0;

  private packetListeners = new Set<FfaPacketListener>();
  private statusListeners = new Set<FfaStatusListener>();
  private lobbyListeners = new Set<FfaLobbyListener>();
  private pingListeners = new Set<FfaPingListener>();
  private guestDropListeners = new Set<FfaGuestDropListener>();
  private hostDropListeners = new Set<FfaHostDropListener>();

  public onPacket(fn: FfaPacketListener): () => void {
    this.packetListeners.add(fn);
    return () => {
      this.packetListeners.delete(fn);
    };
  }

  public onStatus(fn: FfaStatusListener): () => void {
    this.statusListeners.add(fn);
    return () => {
      this.statusListeners.delete(fn);
    };
  }

  public onLobbyChange(fn: FfaLobbyListener): () => void {
    this.lobbyListeners.add(fn);
    return () => {
      this.lobbyListeners.delete(fn);
    };
  }

  public onPing(fn: FfaPingListener): () => void {
    this.pingListeners.add(fn);
    return () => {
      this.pingListeners.delete(fn);
    };
  }

  public onGuestDrop(fn: FfaGuestDropListener): () => void {
    this.guestDropListeners.add(fn);
    return () => {
      this.guestDropListeners.delete(fn);
    };
  }

  public onHostDisconnect(fn: FfaHostDropListener): () => void {
    this.hostDropListeners.add(fn);
    return () => {
      this.hostDropListeners.delete(fn);
    };
  }

  private setStatus(
    status: FfaNetworkStatus,
    errorMessage: string | null = null
  ): void {
    this.status = status;
    this.errorMessage = errorMessage;
    for (const fn of this.statusListeners) {
      fn(status, errorMessage);
    }
  }

  private emitLobby(): void {
    const info = {
      roomCode: this.roomCode,
      mySlotId: this.mySlotId,
      totalPlayers: this.totalPlayers,
      humanSlots: [...this.humanSlots],
      cpuDifficulty: this.cpuDifficulty,
      roomLocked: this.roomLocked,
    };
    for (const fn of this.lobbyListeners) {
      fn(info);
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

  private recomputeHumanSlots(): void {
    const slots = [1, ...Array.from(this.guests.keys())].sort((a, b) => a - b);
    this.humanSlots = slots;
  }

  public isActive(): boolean {
    if (this.role === 'host') return Boolean(this.peer && !this.peer.destroyed);
    if (this.role === 'guest') return Boolean(this.hostConn && this.hostConn.open);
    return false;
  }

  public getConnectedGuestSlots(): number[] {
    return Array.from(this.guests.keys()).sort((a, b) => a - b);
  }

  public setHostConfig(
    totalPlayers: number,
    cpuDifficulty: import('./types').CpuDifficulty
  ): void {
    const minNeeded = Math.max(3, 1 + this.guests.size);
    const clamped = Math.max(minNeeded, Math.min(8, Math.round(totalPlayers)));
    this.totalPlayers = clamped;
    this.cpuDifficulty = cpuDifficulty;
    if (this.role === 'host' && this.status === 'open') {
      this.broadcast({
        type: 'ffa_lobby_update',
        totalPlayers: this.totalPlayers,
        humanSlots: this.humanSlots,
        cpuDifficulty: this.cpuDifficulty,
      });
    }
    this.emitLobby();
  }

  public createRoom(
    totalPlayers: number,
    cpuDifficulty: import('./types').CpuDifficulty
  ): void {
    this.teardownPeerOnly();
    this.intentionalClose = false;
    this.wasConnected = false;
    this.rejectedReason = null;
    this.role = 'host';
    this.mySlotId = 1;
    this.totalPlayers = Math.max(3, Math.min(8, Math.round(totalPlayers)));
    this.cpuDifficulty = cpuDifficulty;
    this.humanSlots = [1];
    this.roomLocked = false;
    this.pingMs = null;
    this.createAttempt = 0;
    this.openHostPeer();
  }

  private openHostPeer(): void {
    this.createAttempt += 1;
    const code = generateRoomCode();
    this.roomCode = code;
    this.setStatus('creating', null);

    const peerId = `${FFA_PEER_ID_PREFIX}${code}`;
    let peer: Peer;
    try {
      peer = new Peer(peerId, PEER_CONFIG);
    } catch {
      this.setStatus('error', FFA_P2P_ERROR_MESSAGE);
      return;
    }
    this.peer = peer;

    this.connectTimer = window.setTimeout(() => {
      if (this.status === 'creating') {
        this.teardownPeerOnly();
        this.setStatus('error', FFA_P2P_ERROR_MESSAGE);
      }
    }, CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      if (this.connectTimer !== null) {
        window.clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.recomputeHumanSlots();
      this.setStatus('open', null);
      this.emitLobby();
    });

    peer.on('connection', (incoming) => {
      if (this.peer !== peer) return;
      this.handleIncomingGuest(incoming);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err?.type === 'unavailable-id' && this.createAttempt < 4) {
        this.teardownPeerOnly();
        this.openHostPeer();
        return;
      }
      if (this.status === 'creating') {
        this.teardownPeerOnly();
        this.setStatus('error', FFA_P2P_ERROR_MESSAGE);
      }
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer || this.intentionalClose) return;
      if (!this.roomLocked && this.status === 'open') {
        try {
          peer.reconnect();
        } catch {
          // ignore
        }
      }
    });
  }

  private allocateSlotId(): number | null {
    for (let slot = 2; slot <= this.totalPlayers; slot++) {
      if (!this.guests.has(slot)) return slot;
    }
    return null;
  }

  private handleIncomingGuest(incoming: DataConnection): void {
    let assignedSlot: number | null = null;

    const rejectAndClose = () => {
      try {
        incoming.send({
          type: 'ffa_reject',
          reason: 'SALA FECHADA OU CHEIA',
        });
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        try {
          incoming.close();
        } catch {
          // ignore
        }
      }, 140);
    };

    const onOpen = () => {
      if (this.role !== 'host' || this.intentionalClose) {
        rejectAndClose();
        return;
      }
      if (this.roomLocked || this.guests.size + 1 >= this.totalPlayers) {
        rejectAndClose();
        return;
      }

      const slotId = this.allocateSlotId();
      if (slotId === null) {
        rejectAndClose();
        return;
      }

      assignedSlot = slotId;
      this.guests.set(slotId, incoming);
      this.recomputeHumanSlots();

      try {
        incoming.send({
          type: 'ffa_welcome',
          roomCode: this.roomCode,
          assignedSlotId: slotId,
          totalPlayers: this.totalPlayers,
          humanSlots: [...this.humanSlots],
          cpuDifficulty: this.cpuDifficulty,
        });
      } catch {
        // ignore
      }

      this.broadcast({
        type: 'ffa_lobby_update',
        totalPlayers: this.totalPlayers,
        humanSlots: [...this.humanSlots],
        cpuDifficulty: this.cpuDifficulty,
      });
      this.emitLobby();
    };

    if (incoming.open) {
      onOpen();
    } else {
      incoming.on('open', onOpen);
    }

    incoming.on('data', (raw) => {
      if (assignedSlot === null) return;
      if (this.guests.get(assignedSlot) !== incoming) return;
      const pkt = raw as import('./types').FfaNetPacket;
      if (!pkt || typeof pkt !== 'object' || typeof pkt.type !== 'string') {
        return;
      }

      if (pkt.type === 'ffa_ping') {
        this.sendTo(assignedSlot, { type: 'ffa_pong', t: pkt.t });
        return;
      }

      if (pkt.type === 'ffa_leave') {
        this.removeGuest(assignedSlot);
        return;
      }

      for (const fn of this.packetListeners) {
        fn(pkt, assignedSlot);
      }
    });

    const handleDrop = () => {
      if (assignedSlot === null) return;
      if (this.guests.get(assignedSlot) !== incoming) return;
      this.removeGuest(assignedSlot);
    };

    incoming.on('close', handleDrop);
    incoming.on('error', handleDrop);
  }

  private removeGuest(slotId: number): void {
    const conn = this.guests.get(slotId);
    if (!conn) return;
    this.guests.delete(slotId);
    try {
      conn.close();
    } catch {
      // ignore
    }
    this.recomputeHumanSlots();
    if (!this.roomLocked && this.status === 'open') {
      this.broadcast({
        type: 'ffa_lobby_update',
        totalPlayers: this.totalPlayers,
        humanSlots: [...this.humanSlots],
        cpuDifficulty: this.cpuDifficulty,
      });
    }
    this.emitLobby();
    for (const fn of this.guestDropListeners) {
      fn(slotId);
    }
  }

  public lockRoomAndGoSelect(): void {
    if (this.role !== 'host') return;
    this.roomLocked = true;
    this.recomputeHumanSlots();
    this.broadcast({
      type: 'ffa_go_select',
      totalPlayers: this.totalPlayers,
      humanSlots: [...this.humanSlots],
      cpuDifficulty: this.cpuDifficulty,
    });
    this.emitLobby();
  }

  public joinRoom(rawCode: string): void {
    const code = sanitizeRoomCode(rawCode);
    if (code.length !== 4) {
      this.setStatus('error', 'DIGITE UM CODIGO VALIDO DE 4 DIGITOS!');
      return;
    }

    this.teardownPeerOnly();
    this.intentionalClose = false;
    this.wasConnected = false;
    this.rejectedReason = null;
    this.role = 'guest';
    this.roomCode = code;
    this.mySlotId = 2;
    this.pingMs = null;
    this.roomLocked = false;
    this.setStatus('connecting', null);

    let peer: Peer;
    try {
      peer = new Peer(PEER_CONFIG);
    } catch {
      this.setStatus('error', FFA_P2P_ERROR_MESSAGE);
      return;
    }
    this.peer = peer;

    this.connectTimer = window.setTimeout(() => {
      if (this.status === 'connecting') {
        this.teardownPeerOnly();
        this.setStatus('error', FFA_P2P_ERROR_MESSAGE);
      }
    }, CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const targetId = `${FFA_PEER_ID_PREFIX}${code}`;
      const conn = peer.connect(targetId, {
        reliable: true,
        serialization: 'json',
      });
      this.bindHostConnection(conn);
    });

    peer.on('error', () => {
      if (this.peer !== peer) return;
      if (this.rejectedReason) return;
      if (!this.wasConnected) {
        this.teardownPeerOnly();
        this.setStatus('error', FFA_P2P_ERROR_MESSAGE);
      } else if (!this.intentionalClose) {
        this.handleHostDrop();
      }
    });
  }

  private bindHostConnection(conn: DataConnection): void {
    this.hostConn = conn;

    conn.on('data', (raw) => {
      if (this.hostConn !== conn) return;
      const pkt = raw as import('./types').FfaNetPacket;
      if (!pkt || typeof pkt !== 'object' || typeof pkt.type !== 'string') {
        return;
      }

      if (pkt.type === 'ffa_reject') {
        this.rejectedReason = pkt.reason || 'SALA FECHADA OU CHEIA';
        this.teardownPeerOnly();
        this.setStatus('error', this.rejectedReason);
        return;
      }

      if (pkt.type === 'ffa_welcome') {
        if (this.connectTimer !== null) {
          window.clearTimeout(this.connectTimer);
          this.connectTimer = null;
        }
        this.wasConnected = true;
        this.roomCode = pkt.roomCode;
        this.mySlotId = pkt.assignedSlotId;
        this.totalPlayers = pkt.totalPlayers;
        this.humanSlots = pkt.humanSlots;
        this.cpuDifficulty = pkt.cpuDifficulty;
        this.setStatus('connected', null);
        this.emitLobby();
        this.startGuestPingLoop();
        return;
      }

      if (pkt.type === 'ffa_lobby_update') {
        this.totalPlayers = pkt.totalPlayers;
        this.humanSlots = pkt.humanSlots;
        this.cpuDifficulty = pkt.cpuDifficulty;
        this.emitLobby();
        return;
      }

      if (pkt.type === 'ffa_go_select') {
        this.roomLocked = true;
        this.totalPlayers = pkt.totalPlayers;
        this.humanSlots = pkt.humanSlots;
        this.cpuDifficulty = pkt.cpuDifficulty;
        this.emitLobby();
      }

      if (pkt.type === 'ffa_pong') {
        const rtt = Math.max(1, Math.round(performance.now() - pkt.t));
        this.pingMs = rtt;
        for (const fn of this.pingListeners) {
          fn(rtt);
        }
        return;
      }

      if (pkt.type === 'ffa_host_leave') {
        this.handleHostDrop();
        return;
      }

      for (const fn of this.packetListeners) {
        fn(pkt, 1);
      }
    });

    conn.on('close', () => {
      if (this.hostConn !== conn || this.intentionalClose) return;
      if (this.rejectedReason) return;
      if (this.wasConnected) {
        this.handleHostDrop();
      } else {
        this.teardownPeerOnly();
        this.setStatus('error', FFA_P2P_ERROR_MESSAGE);
      }
    });

    conn.on('error', () => {
      if (this.hostConn !== conn || this.intentionalClose) return;
      if (this.rejectedReason) return;
      if (this.wasConnected) {
        this.handleHostDrop();
      } else {
        this.teardownPeerOnly();
        this.setStatus('error', FFA_P2P_ERROR_MESSAGE);
      }
    });
  }

  private startGuestPingLoop(): void {
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
    }
    const sendPing = () => {
      if (this.hostConn && this.hostConn.open) {
        this.sendToHost({ type: 'ffa_ping', t: performance.now() });
      }
    };
    window.setTimeout(sendPing, 250);
    this.pingInterval = window.setInterval(sendPing, PING_INTERVAL_MS);
  }

  private handleHostDrop(): void {
    if (this.status === 'disconnected') return;
    this.teardownPeerOnly();
    this.setStatus('disconnected', 'HOST DESCONECTADO');
    for (const fn of this.hostDropListeners) {
      fn();
    }
  }

  public sendTo(slotId: number, packet: import('./types').FfaNetPacket): void {
    const conn = this.guests.get(slotId);
    if (!conn || !conn.open) return;
    try {
      conn.send(packet);
    } catch {
      // ignore
    }
  }

  public broadcast(packet: import('./types').FfaNetPacket): void {
    for (const conn of this.guests.values()) {
      if (!conn.open) continue;
      try {
        conn.send(packet);
      } catch {
        // ignore
      }
    }
  }

  public sendToHost(packet: import('./types').FfaNetPacket): void {
    if (!this.hostConn || !this.hostConn.open) return;
    try {
      this.hostConn.send(packet);
    } catch {
      // ignore
    }
  }

  private teardownPeerOnly(): void {
    this.clearTimers();
    for (const conn of this.guests.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.guests.clear();

    const oldHost = this.hostConn;
    this.hostConn = null;
    if (oldHost) {
      try {
        oldHost.close();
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
    if (this.role === 'host') {
      this.broadcast({ type: 'ffa_host_leave' });
    } else if (this.role === 'guest' && this.hostConn && this.hostConn.open) {
      try {
        this.hostConn.send({ type: 'ffa_leave' });
      } catch {
        // ignore
      }
    }
    this.teardownPeerOnly();
    this.role = null;
    this.roomCode = '';
    this.mySlotId = 1;
    this.humanSlots = [1];
    this.roomLocked = false;
    this.pingMs = null;
    this.wasConnected = false;
    this.rejectedReason = null;
    this.setStatus('idle', null);
  }

  public destroy(): void {
    this.disconnect();
    this.packetListeners.clear();
    this.statusListeners.clear();
    this.lobbyListeners.clear();
    this.pingListeners.clear();
    this.guestDropListeners.clear();
    this.hostDropListeners.clear();
  }
}

/* ============================================================================
 * MISSÃO 16°C — DROP-IN CO-OP P2P MANAGER (HOST P1 + UP TO 5 GUESTS P2..P6)
 * ========================================================================== */

const M16_PEER_ID_PREFIX = 'office-fighter-ii-m16-';
export const M16_MAX_PLAYERS = 6;
export const M16_P2P_ERROR_MESSAGE =
  'FALHA NA CONEXAO P2P — VERIFIQUE O CODIGO OU USE O HOTSPOT DE UM CELULAR!';

export type M16NetworkStatus =
  | 'idle'
  | 'creating'
  | 'open'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'disconnected';

type M16PacketListener = (
  pkt: import('./types').M16NetPacket,
  fromSlotId: number
) => void;
type M16StatusListener = (
  status: M16NetworkStatus,
  errorMessage: string | null
) => void;
type M16PingListener = (pingMs: number) => void;
type M16GuestDropListener = (slotId: number) => void;
type M16HostDropListener = () => void;
type M16AfkKickListener = (reason: string) => void;

export class Mission16NetworkManager {
  private peer: Peer | null = null;
  private guests = new Map<number, DataConnection>();
  private hostConn: DataConnection | null = null;

  public role: OnlineRole | null = null;
  public roomCode = '';
  public mySlotId = 1;
  public currentSectionIndex = 0;
  public status: M16NetworkStatus = 'idle';
  public errorMessage: string | null = null;
  public pingMs: number | null = null;

  private connectTimer: number | null = null;
  private pingInterval: number | null = null;
  private wasConnected = false;
  private intentionalClose = false;
  private rejectedReason: string | null = null;
  private createAttempt = 0;

  private packetListeners = new Set<M16PacketListener>();
  private statusListeners = new Set<M16StatusListener>();
  private pingListeners = new Set<M16PingListener>();
  private guestDropListeners = new Set<M16GuestDropListener>();
  private hostDropListeners = new Set<M16HostDropListener>();
  private afkKickListeners = new Set<M16AfkKickListener>();

  public onPacket(fn: M16PacketListener): () => void {
    this.packetListeners.add(fn);
    return () => {
      this.packetListeners.delete(fn);
    };
  }

  public onStatus(fn: M16StatusListener): () => void {
    this.statusListeners.add(fn);
    return () => {
      this.statusListeners.delete(fn);
    };
  }

  public onPing(fn: M16PingListener): () => void {
    this.pingListeners.add(fn);
    return () => {
      this.pingListeners.delete(fn);
    };
  }

  public onGuestDrop(fn: M16GuestDropListener): () => void {
    this.guestDropListeners.add(fn);
    return () => {
      this.guestDropListeners.delete(fn);
    };
  }

  public onHostDisconnect(fn: M16HostDropListener): () => void {
    this.hostDropListeners.add(fn);
    return () => {
      this.hostDropListeners.delete(fn);
    };
  }

  public onAfkKick(fn: M16AfkKickListener): () => void {
    this.afkKickListeners.add(fn);
    return () => {
      this.afkKickListeners.delete(fn);
    };
  }

  private setStatus(
    status: M16NetworkStatus,
    errorMessage: string | null = null
  ): void {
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

  public getConnectedCount(): number {
    return 1 + this.guests.size;
  }

  public getGuestSlots(): number[] {
    return Array.from(this.guests.keys()).sort((a, b) => a - b);
  }

  public isHostOpen(): boolean {
    return this.role === 'host' && Boolean(this.peer && !this.peer.destroyed);
  }

  public isGuestConnected(): boolean {
    return (
      this.role === 'guest' && Boolean(this.hostConn && this.hostConn.open)
    );
  }

  /**
   * Opens a Drop-In Co-op Host room immediately (zero waiting room).
   * Assigns a 4-digit room code synchronously so HUD shows SALA: XXXX right away.
   */
  public createRoom(): string {
    this.teardownPeerOnly();
    this.intentionalClose = false;
    this.wasConnected = false;
    this.rejectedReason = null;
    this.role = 'host';
    this.mySlotId = 1;
    this.currentSectionIndex = 0;
    this.pingMs = null;
    this.createAttempt = 0;
    this.openHostPeer();
    return this.roomCode;
  }

  private openHostPeer(): void {
    this.createAttempt += 1;
    const code = generateRoomCode();
    this.roomCode = code;
    this.setStatus('creating', null);

    const peerId = `${M16_PEER_ID_PREFIX}${code}`;
    let peer: Peer;
    try {
      peer = new Peer(peerId, PEER_CONFIG);
    } catch {
      // Allow Host to keep playing solo offline seamlessly even if PeerJS fails
      this.setStatus('error', M16_P2P_ERROR_MESSAGE);
      return;
    }
    this.peer = peer;

    this.connectTimer = window.setTimeout(() => {
      if (this.status === 'creating') {
        this.setStatus('error', M16_P2P_ERROR_MESSAGE);
      }
    }, CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      if (this.connectTimer !== null) {
        window.clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.setStatus('open', null);
    });

    peer.on('connection', (incoming) => {
      if (this.peer !== peer) return;
      this.handleIncomingGuest(incoming);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err?.type === 'unavailable-id' && this.createAttempt < 4) {
        this.teardownPeerOnly();
        this.openHostPeer();
        return;
      }
      if (this.status === 'creating') {
        this.setStatus('error', M16_P2P_ERROR_MESSAGE);
      }
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer || this.intentionalClose) return;
      if (this.status === 'open') {
        try {
          peer.reconnect();
        } catch {
          // ignore
        }
      }
    });
  }

  private allocateSlotId(): number | null {
    for (let slot = 2; slot <= M16_MAX_PLAYERS; slot++) {
      if (!this.guests.has(slot)) return slot;
    }
    return null;
  }

  private handleIncomingGuest(incoming: DataConnection): void {
    let assignedSlot: number | null = null;

    const rejectAndClose = (reason: string) => {
      try {
        incoming.send({ type: 'm16_reject', reason });
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        try {
          incoming.close();
        } catch {
          // ignore
        }
      }, 150);
    };

    const onOpen = () => {
      if (this.role !== 'host' || this.intentionalClose) {
        rejectAndClose('SALA ENCERRADA');
        return;
      }
      const slotId = this.allocateSlotId();
      if (slotId === null) {
        rejectAndClose('SALA CHEIA (6/6 JOGADORES)!');
        return;
      }
      assignedSlot = slotId;
      this.guests.set(slotId, incoming);

      try {
        incoming.send({
          type: 'm16_welcome',
          roomCode: this.roomCode,
          assignedSlotId: slotId,
          sectionIndex: this.currentSectionIndex,
          playerCount: 1 + this.guests.size,
        });
      } catch {
        // ignore
      }
    };

    if (incoming.open) {
      onOpen();
    } else {
      incoming.on('open', onOpen);
    }

    incoming.on('data', (raw) => {
      if (assignedSlot === null) return;
      if (this.guests.get(assignedSlot) !== incoming) return;
      const pkt = raw as import('./types').M16NetPacket;
      if (!pkt || typeof pkt !== 'object' || typeof pkt.type !== 'string') {
        return;
      }

      if (pkt.type === 'm16_ping') {
        this.sendTo(assignedSlot, { type: 'm16_pong', t: pkt.t });
        return;
      }

      if (pkt.type === 'm16_leave') {
        this.removeGuest(assignedSlot);
        return;
      }

      for (const fn of this.packetListeners) {
        fn(pkt, assignedSlot);
      }
    });

    const handleDrop = () => {
      if (assignedSlot === null) return;
      if (this.guests.get(assignedSlot) !== incoming) return;
      this.removeGuest(assignedSlot);
    };

    incoming.on('close', handleDrop);
    incoming.on('error', handleDrop);
  }

  public kickGuestAfk(
    slotId: number,
    reason = 'REMOVIDO POR INATIVIDADE (30s)'
  ): void {
    if (this.role !== 'host') return;
    const conn = this.guests.get(slotId);
    if (!conn) return;
    this.guests.delete(slotId);
    try {
      if (conn.open) {
        conn.send({ type: 'm16_afk_kick', reason });
      }
    } catch {
      // ignore
    }
    window.setTimeout(() => {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }, 120);
    for (const fn of this.guestDropListeners) {
      fn(slotId);
    }
  }

  private removeGuest(slotId: number): void {
    const conn = this.guests.get(slotId);
    if (!conn) return;
    this.guests.delete(slotId);
    try {
      conn.close();
    } catch {
      // ignore
    }
    for (const fn of this.guestDropListeners) {
      fn(slotId);
    }
  }

  public joinRoom(rawCode: string): void {
    const code = sanitizeRoomCode(rawCode);
    if (code.length !== 4) {
      this.setStatus('error', 'DIGITE UM CODIGO VALIDO DE 4 DIGITOS!');
      return;
    }

    this.teardownPeerOnly();
    this.intentionalClose = false;
    this.wasConnected = false;
    this.rejectedReason = null;
    this.role = 'guest';
    this.roomCode = code;
    this.mySlotId = 2;
    this.pingMs = null;
    this.setStatus('connecting', null);

    let peer: Peer;
    try {
      peer = new Peer(PEER_CONFIG);
    } catch {
      this.setStatus('error', M16_P2P_ERROR_MESSAGE);
      return;
    }
    this.peer = peer;

    this.connectTimer = window.setTimeout(() => {
      if (this.status === 'connecting') {
        this.teardownPeerOnly();
        this.setStatus('error', M16_P2P_ERROR_MESSAGE);
      }
    }, CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const targetId = `${M16_PEER_ID_PREFIX}${code}`;
      const conn = peer.connect(targetId, {
        reliable: true,
        serialization: 'json',
      });
      this.bindHostConnection(conn);
    });

    peer.on('error', () => {
      if (this.peer !== peer) return;
      if (this.rejectedReason) return;
      if (!this.wasConnected) {
        this.teardownPeerOnly();
        this.setStatus('error', M16_P2P_ERROR_MESSAGE);
      } else if (!this.intentionalClose) {
        this.handleHostDrop();
      }
    });
  }

  private bindHostConnection(conn: DataConnection): void {
    this.hostConn = conn;

    conn.on('data', (raw) => {
      if (this.hostConn !== conn) return;
      const pkt = raw as import('./types').M16NetPacket;
      if (!pkt || typeof pkt !== 'object' || typeof pkt.type !== 'string') {
        return;
      }

      if (pkt.type === 'm16_reject') {
        this.rejectedReason = pkt.reason || 'SALA CHEIA OU ENCERRADA';
        this.teardownPeerOnly();
        this.setStatus('error', this.rejectedReason);
        return;
      }

      if (pkt.type === 'm16_afk_kick') {
        const reason = pkt.reason || 'REMOVIDO POR INATIVIDADE (30s)';
        this.rejectedReason = reason;
        this.intentionalClose = true;
        this.teardownPeerOnly();
        this.role = null;
        this.wasConnected = false;
        this.setStatus('idle', reason);
        for (const fn of this.afkKickListeners) {
          fn(reason);
        }
        return;
      }

      if (pkt.type === 'm16_welcome') {
        if (this.connectTimer !== null) {
          window.clearTimeout(this.connectTimer);
          this.connectTimer = null;
        }
        this.wasConnected = true;
        this.roomCode = pkt.roomCode;
        this.mySlotId = pkt.assignedSlotId;
        this.currentSectionIndex = pkt.sectionIndex;
        this.setStatus('connected', null);
        this.startGuestPingLoop();
      }

      if (pkt.type === 'm16_pong') {
        const rtt = Math.max(1, Math.round(performance.now() - pkt.t));
        this.pingMs = rtt;
        for (const fn of this.pingListeners) {
          fn(rtt);
        }
        return;
      }

      if (pkt.type === 'm16_host_leave') {
        this.handleHostDrop();
        return;
      }

      for (const fn of this.packetListeners) {
        fn(pkt, 1);
      }
    });

    conn.on('close', () => {
      if (this.hostConn !== conn || this.intentionalClose) return;
      if (this.rejectedReason) return;
      if (this.wasConnected) {
        this.handleHostDrop();
      } else {
        this.teardownPeerOnly();
        this.setStatus('error', M16_P2P_ERROR_MESSAGE);
      }
    });

    conn.on('error', () => {
      if (this.hostConn !== conn || this.intentionalClose) return;
      if (this.rejectedReason) return;
      if (this.wasConnected) {
        this.handleHostDrop();
      } else {
        this.teardownPeerOnly();
        this.setStatus('error', M16_P2P_ERROR_MESSAGE);
      }
    });
  }

  private startGuestPingLoop(): void {
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
    }
    const sendPing = () => {
      if (this.hostConn && this.hostConn.open) {
        this.sendToHost({ type: 'm16_ping', t: performance.now() });
      }
    };
    window.setTimeout(sendPing, 250);
    this.pingInterval = window.setInterval(sendPing, PING_INTERVAL_MS);
  }

  private handleHostDrop(): void {
    if (this.status === 'disconnected') return;
    this.teardownPeerOnly();
    this.setStatus('disconnected', 'HOST DESCONECTADO');
    for (const fn of this.hostDropListeners) {
      fn();
    }
  }

  public sendTo(slotId: number, packet: import('./types').M16NetPacket): void {
    const conn = this.guests.get(slotId);
    if (!conn || !conn.open) return;
    try {
      conn.send(packet);
    } catch {
      // ignore
    }
  }

  public broadcast(packet: import('./types').M16NetPacket): void {
    for (const conn of this.guests.values()) {
      if (!conn.open) continue;
      try {
        conn.send(packet);
      } catch {
        // ignore
      }
    }
  }

  public sendToHost(packet: import('./types').M16NetPacket): void {
    if (!this.hostConn || !this.hostConn.open) return;
    try {
      this.hostConn.send(packet);
    } catch {
      // ignore
    }
  }

  private teardownPeerOnly(): void {
    this.clearTimers();
    for (const conn of this.guests.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.guests.clear();

    const oldHost = this.hostConn;
    this.hostConn = null;
    if (oldHost) {
      try {
        oldHost.close();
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
    if (this.role === 'host') {
      this.broadcast({ type: 'm16_host_leave' });
    } else if (this.role === 'guest' && this.hostConn && this.hostConn.open) {
      try {
        this.hostConn.send({ type: 'm16_leave' });
      } catch {
        // ignore
      }
    }
    this.teardownPeerOnly();
    this.role = null;
    this.roomCode = '';
    this.mySlotId = 1;
    this.currentSectionIndex = 0;
    this.pingMs = null;
    this.wasConnected = false;
    this.rejectedReason = null;
    this.setStatus('idle', null);
  }

  public destroy(): void {
    this.disconnect();
    this.packetListeners.clear();
    this.statusListeners.clear();
    this.pingListeners.clear();
    this.guestDropListeners.clear();
    this.hostDropListeners.clear();
    this.afkKickListeners.clear();
  }
}
