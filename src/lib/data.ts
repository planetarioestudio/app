import { getIdTokenResult, type User } from "firebase/auth";
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type Unsubscribe,
  where,
} from "firebase/firestore";
import { requireDb, ownerEmail } from "./firebase";
import { lotExpired, stockResult } from "./domain";
import { today } from "./utils";
import {
  emailIndexId,
  normalizeEmail,
  portalPaymentFields,
  portalProjectFields,
} from "./portal";
import type {
  AdminData,
  AvailabilitySlot,
  AnamneseRequest,
  AnamneseSubmission,
  ClientAccess,
  FormTemplate,
  Client,
  Payment,
  Product,
  Project,
  PublicBooking,
  StockLot,
} from "./types";

export const collectionNames: (keyof AdminData)[] = [
  "clients",
  "projects",
  "sessions",
  "availabilitySlots",
  "publicBookings",
  "quotes",
  "payments",
  "expenses",
  "products",
  "stockLots",
  "stockMovements",
  "clientAccess",
  "formTemplates",
  "anamneseRequests",
  "anamneseSubmissions",
  "anamneseReviews",
];

export function emptyAdminData(): AdminData {
  return {
    clients: [],
    projects: [],
    sessions: [],
    availabilitySlots: [],
    publicBookings: [],
    quotes: [],
    payments: [],
    expenses: [],
    products: [],
    stockLots: [],
    stockMovements: [],
    clientAccess: [],
    formTemplates: [],
    anamneseRequests: [],
    anamneseSubmissions: [],
    anamneseReviews: [],
  };
}

export async function initializeIdentity(
  user: User,
): Promise<"owner" | "client"> {
  const db = requireDb();
  const email = normalizeEmail(user.email || "");
  const google = user.providerData.some((p) => p.providerId === "google.com");
  if (!user.emailVerified || !google || !email)
    throw new Error("Entre com uma conta Google com email verificado.");
  if (email === ownerEmail.toLowerCase()) return "owner";
  const accessRef = doc(db, "clientAccess", user.uid);
  const access = await getDoc(accessRef);
  if (access.exists()) {
    if (access.data().active !== true)
      await updateDoc(accessRef, {
        active: true,
        linkedAt: serverTimestamp(),
        linkedBy: "self",
      });
    return "client";
  }

  // A conta é vinculada automaticamente quando o e-mail Google corresponde
  // de forma única a um cliente já cadastrado. Assim, o link público pode ser
  // usado sem que o estúdio prepare uma solicitação individual antes.
  const indexRef = doc(db, "clientEmailIndex", await emailIndexId(email));
  const linked = await runTransaction(db, async (tx) => {
    const [currentAccess, index] = await Promise.all([
      tx.get(accessRef),
      tx.get(indexRef),
    ]);
    if (currentAccess.exists()) return true;
    const uniqueMatch =
      index.exists() &&
      index.data().status === "unique" &&
      !!index.data().clientId &&
      (!index.data().claimedUid || index.data().claimedUid === user.uid);
    if (!uniqueMatch) return false;
    if (index.data().claimedUid !== user.uid)
      tx.update(indexRef, { claimedUid: user.uid });
    tx.set(accessRef, {
      clientId: index.data().clientId,
      verifiedGoogleEmail: user.email,
      active: true,
      linkedAt: serverTimestamp(),
      linkedBy: "self",
    });
    return true;
  });
  if (linked) return "client";
  return "client";
}

export function watchAdmin(
  onChange: (data: AdminData) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const db = requireDb();
  const state = emptyAdminData();
  const seen = new Set<string>();
  const stops = collectionNames.map((name) =>
    onSnapshot(
      collection(db, name),
      (snap) => {
        // Only the owner receives collection listeners. Clients use single-document reads.
        (state as unknown as Record<string, DocumentData[]>)[name] =
          snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        seen.add(name);
        if (seen.size === collectionNames.length) onChange({ ...state });
      },
      onError,
    ),
  );
  return () => stops.forEach((stop) => stop());
}

export async function createRecord(name: keyof AdminData, data: DocumentData) {
  const db = requireDb();
  const ref = doc(collection(db, name));
  const record = {
    ...data,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (name === "clients") {
    const client = record as Client;
    const email = normalizeEmail(client.email || "");
    const indexRef = email
      ? doc(db, "clientEmailIndex", await emailIndexId(email))
      : null;
    await runTransaction(db, async (tx) => {
      const index = indexRef ? await tx.get(indexRef) : null;
      tx.set(ref, record);
      tx.set(doc(db, "clientPortal", ref.id), {
        name: client.name,
        birthDate: client.birthDate,
        phone: client.phone,
        email,
        instagram: client.instagram,
        updatedAt: serverTimestamp(),
      });
      if (indexRef) {
        if (index?.exists())
          tx.update(indexRef, { status: "ambiguous", clientId: "" });
        else
          tx.set(indexRef, {
            emailLower: email,
            clientId: ref.id,
            status: "unique",
            claimedUid: "",
          });
      }
    });
    return ref;
  }
  if (name === "projects" || name === "payments") {
    const batch = writeBatch(db);
    batch.set(ref, record);
    if (name === "projects") {
      const project = record as Project;
      batch.set(doc(db, "clientPortal", project.clientId, "projects", ref.id), {
        ...portalProjectFields(project),
        updatedAt: serverTimestamp(),
      });
    } else {
      const payment = record as Payment;
      const project = await getDoc(doc(db, "projects", payment.projectId));
      if (!project.exists()) throw new Error("Projeto não encontrado.");
      const clientId = project.data().clientId as string;
      batch.set(doc(db, "clientPortal", clientId, "payments", ref.id), {
        ...portalPaymentFields(payment, clientId),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return ref;
  }
  await setDoc(ref, record);
  return ref;
}

type AnyRef = DocumentReference<DocumentData>;

function addRef(refs: Map<string, AnyRef>, ref: AnyRef) {
  refs.set(ref.path, ref);
}

async function deleteRefs(refs: Iterable<AnyRef>) {
  const db = requireDb();
  const list = [...refs];
  for (let offset = 0; offset < list.length; offset += 400) {
    const batch = writeBatch(db);
    list.slice(offset, offset + 400).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
}

function projectDeletionRefs(
  project: Project,
  data: AdminData,
  refs: Map<string, AnyRef>,
) {
  const db = requireDb();
  const sessions = data.sessions.filter(
    (item) => item.projectId === project.id,
  );
  const payments = data.payments.filter(
    (item) => item.projectId === project.id,
  );
  const requests = data.anamneseRequests.filter(
    (item) => item.projectId === project.id,
  );
  const submissions = data.anamneseSubmissions.filter(
    (item) => item.projectId === project.id,
  );
  const anamneseIds = new Set([
    ...requests.map((item) => item.id),
    ...submissions.map((item) => item.id),
  ]);
  const sessionIds = new Set(sessions.map((item) => item.id));

  addRef(refs, doc(db, "projects", project.id));
  addRef(
    refs,
    doc(db, "clientPortal", project.clientId, "projects", project.id),
  );
  sessions.forEach((item) => addRef(refs, doc(db, "sessions", item.id)));
  data.stockMovements
    .filter((item) => sessionIds.has(item.sessionId))
    .forEach((item) => addRef(refs, doc(db, "stockMovements", item.id)));
  data.quotes
    .filter((item) => item.projectId === project.id)
    .forEach((item) => addRef(refs, doc(db, "quotes", item.id)));
  payments.forEach((item) => {
    addRef(refs, doc(db, "payments", item.id));
    addRef(
      refs,
      doc(db, "clientPortal", project.clientId, "payments", item.id),
    );
  });
  data.expenses
    .filter((item) => item.projectId === project.id)
    .forEach((item) => addRef(refs, doc(db, "expenses", item.id)));
  requests.forEach((item) =>
    addRef(refs, doc(db, "anamneseRequests", item.id)),
  );
  submissions.forEach((item) =>
    addRef(refs, doc(db, "anamneseSubmissions", item.id)),
  );
  data.anamneseReviews
    .filter((item) => anamneseIds.has(item.id))
    .forEach((item) => addRef(refs, doc(db, "anamneseReviews", item.id)));
}

export async function deleteClient(client: Client, data: AdminData) {
  const db = requireDb();
  const refs = new Map<string, AnyRef>();
  data.projects
    .filter((item) => item.clientId === client.id)
    .forEach((project) => projectDeletionRefs(project, data, refs));

  const requests = data.anamneseRequests.filter(
    (item) => item.clientId === client.id,
  );
  const submissions = data.anamneseSubmissions.filter(
    (item) => item.clientId === client.id,
  );
  const anamneseIds = new Set([
    ...requests.map((item) => item.id),
    ...submissions.map((item) => item.id),
  ]);
  requests.forEach((item) =>
    addRef(refs, doc(db, "anamneseRequests", item.id)),
  );
  submissions.forEach((item) =>
    addRef(refs, doc(db, "anamneseSubmissions", item.id)),
  );
  data.anamneseReviews
    .filter((item) => anamneseIds.has(item.id))
    .forEach((item) => addRef(refs, doc(db, "anamneseReviews", item.id)));

  const [accessSnapshot, portalProjects, portalPayments] = await Promise.all([
    getDocs(collection(db, "clientAccess")),
    getDocs(collection(db, "clientPortal", client.id, "projects")),
    getDocs(collection(db, "clientPortal", client.id, "payments")),
  ]);
  const currentAccess = accessSnapshot.docs.map(
    (item) => ({ id: item.id, ...item.data() }) as ClientAccess,
  );
  portalProjects.docs.forEach((item) => addRef(refs, item.ref));
  portalPayments.docs.forEach((item) => addRef(refs, item.ref));
  addRef(refs, doc(db, "clientPortal", client.id));
  addRef(refs, doc(db, "clients", client.id));

  const email = normalizeEmail(client.email || "");
  const sameEmail = email
    ? data.clients.filter(
        (item) =>
          item.id !== client.id && normalizeEmail(item.email || "") === email,
      )
    : [];
  const preferred = sameEmail.filter((item) => item.source !== "autocadastro");
  const canonical =
    sameEmail.length === 1
      ? sameEmail[0]
      : preferred.length === 1
        ? preferred[0]
        : null;
  const linkedAccess = currentAccess.filter(
    (item) => item.clientId === client.id,
  );
  if (!canonical)
    linkedAccess.forEach((item) =>
      addRef(refs, doc(db, "clientAccess", item.id)),
    );

  await deleteRefs(refs.values());

  const finalBatch = writeBatch(db);
  let finalWrites = 0;
  if (canonical)
    linkedAccess.forEach((item) => {
      finalBatch.update(doc(db, "clientAccess", item.id), {
        clientId: canonical.id,
        linkedAt: serverTimestamp(),
        linkedBy: "owner",
      });
      finalWrites += 1;
    });
  if (email) {
    const indexRef = doc(db, "clientEmailIndex", await emailIndexId(email));
    finalWrites += 1;
    if (!sameEmail.length) finalBatch.delete(indexRef);
    else if (canonical)
      finalBatch.set(indexRef, {
        emailLower: email,
        clientId: canonical.id,
        status: "unique",
        claimedUid:
          linkedAccess[0]?.id ||
          currentAccess.find((item) => item.clientId === canonical.id)?.id ||
          "",
      });
    else
      finalBatch.set(indexRef, {
        emailLower: email,
        clientId: "",
        status: "ambiguous",
        claimedUid: "",
      });
  }
  if (finalWrites) await finalBatch.commit();
}

export async function deleteProject(project: Project, data: AdminData) {
  const refs = new Map<string, AnyRef>();
  projectDeletionRefs(project, data, refs);
  await deleteRefs(refs.values());
}

export async function resetStudioData() {
  const db = requireDb();
  const topLevelCollections = [
    ...collectionNames,
    "clientEmailIndex",
    "clientPortal",
    "portalSettings",
    "settings",
  ];
  const snapshots = await Promise.all([
    ...topLevelCollections.map((name) => getDocs(collection(db, name))),
    getDocs(collectionGroup(db, "projects")),
    getDocs(collectionGroup(db, "payments")),
  ]);
  const refs = new Map<string, AnyRef>();
  snapshots.forEach((snapshot) =>
    snapshot.docs.forEach((item) => addRef(refs, item.ref)),
  );
  await deleteRefs(refs.values());
  return refs.size;
}

export function watchAvailableSlots(
  onChange: (slots: AvailabilitySlot[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(
      collection(requireDb(), "availabilitySlots"),
      where("active", "==", true),
    ),
    (snap) =>
      onChange(
        snap.docs
          .map((item) => ({ id: item.id, ...item.data() }) as AvailabilitySlot)
          .sort((a, b) => a.startAt.localeCompare(b.startAt)),
      ),
    onError,
  );
}

export type PublicBookingInput = Pick<
  PublicBooking,
  "customerName" | "phone" | "email" | "notes"
>;

export async function requestPublicBooking(
  slotId: string,
  input: PublicBookingInput,
) {
  const db = requireDb();
  const slotRef = doc(db, "availabilitySlots", slotId);
  const bookingRef = doc(collection(db, "publicBookings"));
  await runTransaction(db, async (tx) => {
    const current = await tx.get(slotRef);
    if (!current.exists())
      throw new Error("Este horário não está mais disponível.");
    const slot = current.data() as AvailabilitySlot;
    if (
      !slot.active ||
      slot.startAtMs <= Date.now() ||
      slot.reservedCount >= slot.capacity
    )
      throw new Error("Este horário acabou de ficar indisponível.");
    tx.update(slotRef, {
      reservedCount: slot.reservedCount + 1,
      lastBookingId: bookingRef.id,
      updatedAt: serverTimestamp(),
    });
    tx.set(bookingRef, {
      slotId,
      startAt: slot.startAt,
      endAt: slot.endAt,
      customerName: input.customerName.trim(),
      phone: input.phone.trim(),
      email: input.email.trim().toLowerCase(),
      notes: input.notes.trim(),
      status: "pendente",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  return bookingRef.id;
}

const bookingOccupiesSlot = (status: PublicBooking["status"]) =>
  status === "pendente" || status === "confirmado";

export async function updatePublicBooking(
  booking: PublicBooking,
  next: Pick<PublicBooking, "status" | "slotId">,
) {
  const db = requireDb();
  const bookingRef = doc(db, "publicBookings", booking.id);
  await runTransaction(db, async (tx) => {
    const bookingSnap = await tx.get(bookingRef);
    if (!bookingSnap.exists())
      throw new Error("Este agendamento não foi encontrado.");
    const currentBooking = {
      id: bookingSnap.id,
      ...bookingSnap.data(),
    } as PublicBooking;
    const oldActive = bookingOccupiesSlot(currentBooking.status);
    const nextActive = bookingOccupiesSlot(next.status);
    if (nextActive && !next.slotId)
      throw new Error("Selecione um horário para manter o agendamento ativo.");

    const slotIds = [
      ...new Set([currentBooking.slotId, next.slotId].filter(Boolean)),
    ];
    const slotSnaps = await Promise.all(
      slotIds.map((id) => tx.get(doc(db, "availabilitySlots", id))),
    );
    const slots = new Map(
      slotSnaps
        .filter((snap) => snap.exists())
        .map((snap) => [snap.id, snap.data() as AvailabilitySlot]),
    );

    if (oldActive && (!nextActive || currentBooking.slotId !== next.slotId)) {
      const oldSlot = slots.get(currentBooking.slotId);
      if (oldSlot)
        tx.update(doc(db, "availabilitySlots", currentBooking.slotId), {
          reservedCount: Math.max(0, oldSlot.reservedCount - 1),
          updatedAt: serverTimestamp(),
        });
    }
    if (nextActive && (!oldActive || currentBooking.slotId !== next.slotId)) {
      const newSlot = slots.get(next.slotId);
      if (!newSlot) throw new Error("Horário não encontrado.");
      if (
        !newSlot.active ||
        newSlot.startAtMs <= Date.now() ||
        newSlot.reservedCount >= newSlot.capacity
      )
        throw new Error("O horário selecionado não tem mais vagas.");
      tx.update(doc(db, "availabilitySlots", next.slotId), {
        reservedCount: newSlot.reservedCount + 1,
        updatedAt: serverTimestamp(),
      });
    }
    const selectedSlot = next.slotId ? slots.get(next.slotId) : undefined;
    tx.update(bookingRef, {
      status: next.status,
      slotId: next.slotId,
      ...(selectedSlot
        ? { startAt: selectedSlot.startAt, endAt: selectedSlot.endAt }
        : {}),
      updatedAt: serverTimestamp(),
    });
  });
}
export async function editRecord(
  name: keyof AdminData,
  id: string,
  data: DocumentData,
) {
  const db = requireDb();
  const ref = doc(db, name, id);
  if (name === "clients") {
    const current = await getDoc(ref);
    if (!current.exists()) throw new Error("Cliente não encontrado.");
    const oldEmail = normalizeEmail(current.data().email || "");
    const next = { ...current.data(), ...data } as Client;
    const newEmail = normalizeEmail(next.email || "");
    const oldIndex = oldEmail
      ? doc(db, "clientEmailIndex", await emailIndexId(oldEmail))
      : null;
    const newIndex = newEmail
      ? doc(db, "clientEmailIndex", await emailIndexId(newEmail))
      : null;
    await runTransaction(db, async (tx) => {
      const [previous, upcoming] = await Promise.all([
        oldIndex ? tx.get(oldIndex) : Promise.resolve(null),
        newIndex && newEmail !== oldEmail
          ? tx.get(newIndex)
          : Promise.resolve(null),
      ]);
      tx.update(ref, { ...data, updatedAt: serverTimestamp() });
      tx.set(
        doc(db, "clientPortal", id),
        {
          name: next.name,
          birthDate: next.birthDate,
          phone: next.phone,
          email: newEmail,
          instagram: next.instagram,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      if (newEmail !== oldEmail) {
        if (oldIndex && previous?.exists() && previous.data().clientId === id)
          tx.delete(oldIndex);
        if (newIndex) {
          if (upcoming?.exists())
            tx.update(newIndex, { status: "ambiguous", clientId: "" });
          else
            tx.set(newIndex, {
              emailLower: newEmail,
              clientId: id,
              status: "unique",
              claimedUid:
                previous?.exists() && previous.data().clientId === id
                  ? previous.data().claimedUid || ""
                  : "",
            });
        }
      }
    });
    return;
  }
  if (name === "projects" || name === "payments") {
    const prior = await getDoc(ref);
    if (!prior.exists()) throw new Error("Registro não encontrado.");
    const merged = { ...prior.data(), ...data };
    const batch = writeBatch(db);
    batch.update(ref, { ...data, updatedAt: serverTimestamp() });
    if (name === "projects") {
      const project = merged as Project;
      const priorClientId = prior.data().clientId as string;
      if (priorClientId !== project.clientId)
        batch.delete(doc(db, "clientPortal", priorClientId, "projects", id));
      batch.set(doc(db, "clientPortal", project.clientId, "projects", id), {
        ...portalProjectFields(project),
        updatedAt: serverTimestamp(),
      });
    } else {
      const payment = merged as Payment;
      const oldProject = await getDoc(
        doc(db, "projects", prior.data().projectId as string),
      );
      const project = await getDoc(doc(db, "projects", payment.projectId));
      if (!project.exists()) throw new Error("Projeto não encontrado.");
      const clientId = project.data().clientId as string;
      if (oldProject.exists() && oldProject.data().clientId !== clientId)
        batch.delete(
          doc(
            db,
            "clientPortal",
            oldProject.data().clientId as string,
            "payments",
            id,
          ),
        );
      batch.set(doc(db, "clientPortal", clientId, "payments", id), {
        ...portalPaymentFields(payment, clientId),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return;
  }
  return updateDoc(ref, { ...data, updatedAt: serverTimestamp() });
}
export async function createFixedRecord(
  name: keyof AdminData,
  id: string,
  data: DocumentData,
) {
  return setDoc(doc(requireDb(), name, id), {
    ...data,
    createdAt: serverTimestamp(),
  });
}
export async function getRecord<T>(
  name: string,
  id: string,
): Promise<T | null> {
  const snap = await getDoc(doc(requireDb(), name, id));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as T) : null;
}

export async function publishTemplate(
  data: Pick<FormTemplate, "questions" | "procedureTerm" | "imageConsentTerm">,
  version: number,
) {
  const db = requireDb();
  const ref = doc(collection(db, "formTemplates"));
  const batch = writeBatch(db);
  batch.set(ref, {
    ...data,
    questionIds: data.questions.flatMap((q) =>
      q.followUp ? [q.id, q.followUp.id] : [q.id],
    ),
    requiredQuestionIds: data.questions
      .filter((q) => q.required)
      .map((q) => q.id),
    version,
    publishedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const settingsRef = doc(db, "portalSettings", "current");
  const settings = await getDoc(settingsRef);
  batch.set(settingsRef, {
    enabled: settings.exists() ? settings.data().enabled === true : false,
    templateId: ref.id,
    version,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  return ref;
}
export async function submitAnamnese(
  user: User,
  request: AnamneseRequest,
  template: FormTemplate,
  answers: Record<string, string>,
  imageUseAccepted: boolean,
) {
  const db = requireDb();
  const ref = doc(db, "anamneseSubmissions", request.id);
  const token = await getIdTokenResult(user, true);
  const authTimeSeconds = Math.floor(Date.parse(token.authTime) / 1000);
  const payload: Omit<AnamneseSubmission, "id"> = {
    clientId: request.clientId,
    projectId: request.projectId,
    requestId: request.id,
    googleUid: user.uid,
    googleEmail: user.email || "",
    templateId: template.id,
    version: template.version,
    answers,
    procedureAccepted: true,
    imageUseAccepted,
    authMethod: "google.com",
    authTimeSeconds,
    signedAt: serverTimestamp(),
  };
  const batch = writeBatch(db);
  batch.set(ref, payload);
  if (request.kind === "initial")
    batch.update(doc(db, "clientPortal", request.clientId), {
      initialSignedAt: serverTimestamp(),
      initialRequestId: request.id,
      updatedAt: serverTimestamp(),
    });
  await batch.commit();
}

export async function addProduct(
  data: Omit<Product, "id" | "createdAt" | "updatedAt" | "quantity">,
) {
  return createRecord("products", { ...data, quantity: 0 });
}

export type StockAction = {
  operationId: string;
  productId: string;
  lotId?: string;
  lotNumber?: string;
  expiryDate?: string;
  supplierName?: string;
  sessionId?: string;
  type: "entrada" | "consumo" | "perda" | "ajuste";
  quantityDelta: number;
  unitCostCents: number;
  note: string;
};

export async function recordStock(
  action: StockAction,
  db: Firestore = requireDb(),
) {
  if (!Number.isFinite(action.quantityDelta) || action.quantityDelta === 0)
    throw new Error("Informe uma quantidade válida.");
  if (action.type === "entrada" && action.quantityDelta < 0)
    throw new Error("Entrada deve ser positiva.");
  if (["consumo", "perda"].includes(action.type) && action.quantityDelta > 0)
    throw new Error("Baixa deve ser negativa.");
  if (action.type === "consumo" && !action.sessionId)
    throw new Error("Selecione a sessão.");
  const productRef = doc(db, "products", action.productId);
  const lotRef = action.lotId
    ? doc(db, "stockLots", action.lotId)
    : doc(collection(db, "stockLots"));
  const movementRef = doc(db, "stockMovements", action.operationId);
  return runTransaction(db, async (transaction) => {
    const [prior, productSnap, lotSnap] = await Promise.all([
      transaction.get(movementRef),
      transaction.get(productRef),
      action.lotId ? transaction.get(lotRef) : Promise.resolve(null),
    ]);
    if (prior.exists()) return prior.id;
    if (!productSnap.exists()) throw new Error("Produto não encontrado.");
    if (action.lotId && !lotSnap?.exists())
      throw new Error("Lote não encontrado.");
    if (!action.lotId && action.type !== "entrada")
      throw new Error("Selecione um lote.");
    const product = productSnap.data() as Product;
    const lot = lotSnap?.data() as StockLot | undefined;
    if (lot && lot.productId !== action.productId)
      throw new Error("Lote de outro produto.");
    if (action.type === "consumo" && lotExpired(lot?.expiryDate || "", today()))
      throw new Error("Lote vencido.");
    const { product: productQuantity, lot: lotQuantity } = stockResult(
      product.quantity,
      lot?.quantity || 0,
      action.quantityDelta,
    );
    transaction.update(productRef, {
      quantity: productQuantity,
      updatedAt: serverTimestamp(),
    });
    if (lot) transaction.update(lotRef, { quantity: lotQuantity });
    else
      transaction.set(lotRef, {
        productId: action.productId,
        lotNumber: action.lotNumber || "",
        expiryDate: action.expiryDate || "",
        supplierName: action.supplierName || "",
        unitCostCents: action.unitCostCents,
        quantity: lotQuantity,
        createdAt: serverTimestamp(),
      });
    transaction.set(movementRef, {
      productId: action.productId,
      lotId: lotRef.id,
      sessionId: action.sessionId || "",
      type: action.type,
      quantityDelta: action.quantityDelta,
      unitCostCents: action.unitCostCents,
      occurredAt: new Date().toISOString(),
      note: action.note,
      operationId: action.operationId,
      createdAt: serverTimestamp(),
    });
    return movementRef.id;
  });
}

export async function getAccess(uid: string): Promise<ClientAccess | null> {
  return getRecord<ClientAccess>("clientAccess", uid);
}
