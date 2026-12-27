const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static(__dirname));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'super-battle.html'));
});

let waiting = null; // 待機中のプレイヤー { id, name, charIdx }
const rooms = new Map(); // roomId -> { p1, p2 }

function leaveAll(socket) {
  if (waiting && waiting.id === socket.id) {
    waiting = null;
  }
  const roomId = socket.data.roomId;
  if (roomId && rooms.has(roomId)) {
    const r = rooms.get(roomId);
    const otherId = r.p1.id === socket.id ? r.p2.id : r.p1.id;
    io.to(otherId).emit('opponentLeft');
    rooms.delete(roomId);
    socket.data.roomId = null;
  }
}

io.on('connection', (socket) => {
  // マッチング開始
  socket.on('findMatch', ({ name, charIdx, stage, bestOf }) => {
    leaveAll(socket);

    const player = {
      id: socket.id,
      name: String(name || 'Player').slice(0, 8),
      charIdx: Number.isInteger(charIdx) ? charIdx : 0,
      stage: ['grass','forest','cave','train','ice','seesaw','shinkansen','elevator','escalator'].includes(stage) ? stage : 'grass',
      bestOf: [1,3,5,7].includes(Number(bestOf)) ? Number(bestOf) : 3
    };

    if (waiting && waiting.id !== socket.id) {
      const p1 = waiting;
      const p2 = player;
      waiting = null;

      const roomId = `room_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      rooms.set(roomId, { p1, p2 });

      const s1 = io.sockets.sockets.get(p1.id);
      const s2 = io.sockets.sockets.get(p2.id);

      if (s1) {
        s1.join(roomId);
        s1.data.roomId = roomId;
      }
      if (s2) {
        s2.join(roomId);
        s2.data.roomId = roomId;
      }

      io.to(p1.id).emit('matchFound', {
        roomId,
        role: 0, // ホスト
        p1: { name: p1.name, charIdx: p1.charIdx, stage: p1.stage, bestOf: p1.bestOf },
        p2: { name: p2.name, charIdx: p2.charIdx, stage: p2.stage, bestOf: p2.bestOf }
      });

      io.to(p2.id).emit('matchFound', {
        roomId,
        role: 1, // ゲスト
        p1: { name: p1.name, charIdx: p1.charIdx, stage: p1.stage, bestOf: p1.bestOf },
        p2: { name: p2.name, charIdx: p2.charIdx, stage: p2.stage, bestOf: p2.bestOf }
      });
    } else {
      waiting = player;
      socket.emit('waiting');
    }
  });

  // キャンセル
  socket.on('cancelMatch', () => {
    if (waiting && waiting.id === socket.id) {
      waiting = null;
    }
  });

  // P2（ゲスト）の入力をP1（ホスト）へ中継
  socket.on('input', (inp) => {
    const roomId = socket.data.roomId;
    if (!roomId || !rooms.has(roomId)) return;
    socket.to(roomId).emit('remoteInput', inp);
  });

  // P1（ホスト）のゲーム状態をP2（ゲスト）へ中継
  socket.on('state', (st) => {
    const roomId = socket.data.roomId;
    if (!roomId || !rooms.has(roomId)) return;
    socket.to(roomId).emit('remoteState', st);
  });

  // 対戦終了・離脱
  socket.on('leaveRoom', () => {
    leaveAll(socket);
  });

  socket.on('disconnect', () => {
    leaveAll(socket);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Super Battle server running on port ${PORT}`);
});
