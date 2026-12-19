import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  query,
  orderBy,
  onSnapshot,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

/**
 * Verifies whether the signed-in user exists in /admins/{uid} with active status.
 */
export async function verifyAdminAccess(db, uid) {
  if (!uid) {
    return { isAdmin: false, adminDoc: null };
  }

  const snap = await getDoc(doc(db, "admins", uid));

  if (!snap.exists()) {
    return { isAdmin: false, adminDoc: null };
  }

  const data = snap.data();

  const validAdmin =
    data.active === true &&
    ["admin", "superadmin"].includes(data.role);

  return {
    isAdmin: validAdmin,
    adminDoc: validAdmin
      ? { id: snap.id, ...data }
      : null
  };
}

/**
 * Real-time subscription to platform statistics across users, tournaments, and registrations.
 */
export function subscribePlatformStats(db, onData, onError) {
  let users = [];
  let tournaments = [];
  let registrations = [];

  const emit = () => {
    const activeTournaments = tournaments.filter((t) =>
      ["live", "active", "ongoing"].includes((t.status || "").toLowerCase())
    ).length;
    const completedTournaments = tournaments.filter(
      (t) => (t.status || "").toLowerCase() === "completed"
    ).length;

    onData({
      totalPlayers: users.length,
      totalTournaments: tournaments.length,
      activeTournaments,
      completedTournaments,
      totalRegistrations: registrations.length
    });
  };

  const unsubUsers = onSnapshot(
    collection(db, "users"),
    (snap) => {
      users = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      emit();
    },
    onError
  );

  const unsubTournaments = onSnapshot(
    collection(db, "tournaments"),
    (snap) => {
      tournaments = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      emit();
    },
    onError
  );

  const unsubRegs = onSnapshot(
    collection(db, "registrations"),
    (snap) => {
      registrations = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      emit();
    },
    onError
  );

  return () => {
    unsubUsers();
    unsubTournaments();
    unsubRegs();
  };
}

/* ---------------- TOURNAMENT MANAGEMENT ---------------- */

export function subscribeAllTournaments(db, onData, onError) {
  const q = query(collection(db, "tournaments"), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError
  );
}

export async function createTournament(db, adminUid, payload) {
  const docRef = await addDoc(collection(db, "tournaments"), {
    title: payload.title.trim(),
    imageUrl: payload.imageUrl?.trim() || "",
    mode: payload.mode || "Solo",
    map: payload.map || "Bermuda",
    entryFee: Math.max(0, Number(payload.entryFee ?? 12)),
    maxSlots: Math.max(2, Number(payload.maxSlots ?? 48)),
    joinedCount: 0,
    prizePool: Math.max(0, Number(payload.prizePool ?? 0)),
    prizeType: payload.prizeType || "fixed", // "fixed" | "variable"
    topDistribution: Array.isArray(payload.topDistribution) ? payload.topDistribution : [],
    matchDate: payload.matchDate || "",
    matchTime: payload.matchTime || "",
    status: payload.published ? "upcoming" : "draft",
    published: Boolean(payload.published),
    rules: payload.rules?.trim() || "Standard IC BATTLE ZONE custom room rules apply.",
    createdBy: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return docRef.id;
}

export async function updateTournament(db, tournamentId, payload) {
  const updates = {
    updatedAt: serverTimestamp()
  };
  if (payload.title !== undefined) updates.title = payload.title.trim();
  if (payload.imageUrl !== undefined) updates.imageUrl = payload.imageUrl.trim();
  if (payload.mode !== undefined) updates.mode = payload.mode;
  if (payload.map !== undefined) updates.map = payload.map;
  if (payload.entryFee !== undefined) updates.entryFee = Math.max(0, Number(payload.entryFee));
  if (payload.maxSlots !== undefined) updates.maxSlots = Math.max(2, Number(payload.maxSlots));
  if (payload.prizePool !== undefined) updates.prizePool = Math.max(0, Number(payload.prizePool));
  if (payload.prizeType !== undefined) updates.prizeType = payload.prizeType;
  if (payload.topDistribution !== undefined) updates.topDistribution = payload.topDistribution;
  if (payload.matchDate !== undefined) updates.matchDate = payload.matchDate;
  if (payload.matchTime !== undefined) updates.matchTime = payload.matchTime;
  if (payload.status !== undefined) updates.status = payload.status;
  if (payload.published !== undefined) updates.published = Boolean(payload.published);
  if (payload.rules !== undefined) updates.rules = payload.rules.trim();

  await updateDoc(doc(db, "tournaments", tournamentId), updates);
}

export async function publishTournament(db, tournamentId, publish = true) {
  await updateDoc(doc(db, "tournaments", tournamentId), {
    published: Boolean(publish),
    status: publish ? "upcoming" : "draft",
    updatedAt: serverTimestamp()
  });
}

export async function deleteTournament(db, tournamentId) {
  await deleteDoc(doc(db, "tournaments", tournamentId));
}

/* ---------------- ANNOUNCEMENT MANAGEMENT ---------------- */

export function subscribeAnnouncements(db, onData, onError) {
  const q = query(collection(db, "announcements"), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError
  );
}

export async function createAnnouncement(db, adminUid, { title, message, pinned = false }) {
  const ref = await addDoc(collection(db, "announcements"), {
    title: title.trim(),
    message: message.trim(),
    pinned: Boolean(pinned),
    createdBy: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return ref.id;
}

export async function updateAnnouncement(db, announcementId, { title, message, pinned }) {
  await updateDoc(doc(db, "announcements", announcementId), {
    title: title.trim(),
    message: message.trim(),
    pinned: Boolean(pinned),
    updatedAt: serverTimestamp()
  });
}

export async function deleteAnnouncement(db, announcementId) {
  await deleteDoc(doc(db, "announcements", announcementId));
}

/* ---------------- REGISTERED PLAYER & PROFILE MANAGEMENT ---------------- */

export function subscribeAllPlayers(db, onData, onError) {
  return onSnapshot(
    collection(db, "users"),
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (b.totalPoints || 0) - (a.totalPoints || 0));
      onData(list);
    },
    onError
  );
}

export function filterPlayers(players, searchTerm) {
  const term = (searchTerm || "").trim().toLowerCase();
  if (!term) return players;
  return players.filter((p) =>
    [p.username, p.playerId, p.ffUid, p.email, p.uid]
      .filter(Boolean)
      .some((val) => String(val).toLowerCase().includes(term))
  );
}

export async function updatePlayerAccountStatus(db, uid, status) {
  const allowed = ["active", "suspended", "banned"];
  if (!allowed.includes(status)) throw new Error("Invalid account status.");
  await updateDoc(doc(db, "users", uid), {
    status,
    updatedAt: serverTimestamp()
  });
}
export async function adminUpdatePlayerProfile(db, uid, { username, ffUid, freeFireUid, totalWins, totalKills, matchesPlayed, totalPoints }) {
  const updates = { updatedAt: serverTimestamp() };

  if (username !== undefined) {
    updates.username = username.trim();
  }

  const finalFreeFireUid = freeFireUid ?? ffUid;

  if (finalFreeFireUid !== undefined) {
    updates.freeFireUid = finalFreeFireUid.trim();
  }

  if (totalWins !== undefined) {
    updates.totalWins = Math.max(0, Number(totalWins));
  }

  if (totalKills !== undefined) {
    updates.totalKills = Math.max(0, Number(totalKills));
  }

  if (matchesPlayed !== undefined) {
    updates.matchesPlayed = Math.max(0, Number(matchesPlayed));
  }

  if (totalPoints !== undefined) {
    updates.totalPoints = Math.max(0, Number(totalPoints));
  }

  await updateDoc(doc(db, "users", uid), updates);
}
/* ---------------- MATCH ROOMS & RESULTS / LEADERBOARD ---------------- */

export async function getTournamentRegistrations(db, tournamentId) {
  const snap = await getDocs(collection(db, "registrations"));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.tournamentId === tournamentId);
}

export async function saveMatchRoomCredentials(db, tournamentId, { roomId, roomPassword, scheduleNote, published }) {
  await setDoc(
    doc(db, "matches", tournamentId),
    {
      tournamentId,
      roomId: roomId.trim(),
      roomPassword: roomPassword.trim(),
      scheduleNote: (scheduleNote || "").trim(),
      published: Boolean(published),
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}

/**
 * Publishes official match results, updates player leaderboard stats,
 * and distributes prize coins once inside an atomic transaction.
 * standings: Array<{ uid, username, playerId, placement, kills, points, prizeCoins }>
 */
export async function adminPublishResultsAndLeaderboard(db, tournamentId, standings) {
  const resultRef = doc(db, "results", tournamentId);
  const tournamentRef = doc(db, "tournaments", tournamentId);

  await runTransaction(db, async (tx) => {
    const existingResult = await tx.get(resultRef);
    if (existingResult.exists() && existingResult.data().prizeDistributed === true) {
      throw new Error("Prizes for this tournament were already distributed.");
    }

    const playerSnapshots = await Promise.all(
      standings.map(async (row) => {
        const userRef = doc(db, "users", row.uid);
        const walletRef = doc(db, "wallets", row.uid);
        const [userSnap, walletSnap] = await Promise.all([
          tx.get(userRef),
          tx.get(walletRef)
        ]);
        return { row, userRef, walletRef, userSnap, walletSnap };
      })
    );

    for (const entry of playerSnapshots) {
      const { row, userRef, walletRef, userSnap, walletSnap } = entry;
      const kills = Math.max(0, Number(row.kills || 0));
      const points = Math.max(0, Number(row.points || 0));
      const placement = Math.max(1, Number(row.placement || 99));
      const prizeCoins = Math.max(0, Number(row.prizeCoins || 0));
      const winIncrement = placement === 1 ? 1 : 0;

      if (userSnap.exists()) {
        const u = userSnap.data();
        tx.update(userRef, {
          totalWins: (u.totalWins || 0) + winIncrement,
          totalKills: (u.totalKills || 0) + kills,
          matchesPlayed: (u.matchesPlayed || 0) + 1,
          totalPoints: (u.totalPoints || 0) + points,
          updatedAt: serverTimestamp()
        });
      }

      if (prizeCoins > 0 && walletSnap.exists()) {
        const currentBal = walletSnap.data().balance || 0;
        const nextBal = currentBal + prizeCoins;
        const txRef = doc(collection(db, "transactions"));
        const notifRef = doc(collection(db, "notifications"));

        tx.update(walletRef, {
          balance: nextBal,
          updatedAt: serverTimestamp()
        });

        tx.set(txRef, {
          uid: row.uid,
          type: "prize_reward",
          amount: prizeCoins,
          balanceAfter: nextBal,
          referenceId: tournamentId,
          note: `Rank #${placement} prize payout`,
          createdAt: serverTimestamp()
        });

        tx.set(notifRef, {
          uid: row.uid,
          type: "prize",
          title: "Prize Coins Credited",
          message: `You received ${prizeCoins} coins for finishing #${placement}.`,
          read: false,
          createdAt: serverTimestamp()
        });
      }
    }

    tx.set(resultRef, {
      tournamentId,
      standings,
      prizeDistributed: true,
      publishedAt: serverTimestamp()
    });

    tx.update(tournamentRef, {
      status: "completed",
      updatedAt: serverTimestamp()
    });
  });
}

export async function adminEditPublishedResults(db, tournamentId, standings) {
  await updateDoc(doc(db, "results", tournamentId), {
    standings,
    updatedAt: serverTimestamp()
  });
}
export function subscribeDepositRequests(db, onData, onError) {
  return onSnapshot(
    collection(db, "depositRequests"),
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...d.data()
      }));
      list.sort((a, b) =>
        (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)
      );
      onData(list);
    },
    onError
  );
}

export function subscribeWithdrawalRequests(db, onData, onError) {
  return onSnapshot(
    collection(db, "withdrawalRequests"),
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...d.data()
      }));
      list.sort((a, b) =>
        (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)
      );
      onData(list);
    },
    onError
  );
}
