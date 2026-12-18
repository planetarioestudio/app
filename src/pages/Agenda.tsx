import { useState, type FormEvent } from "react";
import {
  Badge,
  Button,
  Empty,
  Field,
  FormActions,
  PageTitle,
  Section,
} from "../components";
import { createRecord, editRecord, updatePublicBooking } from "../lib/data";
import type {
  AdminData,
  AvailabilitySlot,
  PublicBooking,
  Session,
} from "../lib/types";
import {
  brl,
  dateTimeBR,
  errorMessage,
  localDateTime,
  moneyInput,
  moneyValue,
  today,
  toIso,
} from "../lib/utils";
import { AgendaCalendar } from "./AgendaCalendar";

const sessionStatuses = [
  "aguardando",
  "confirmada",
  "em atendimento",
  "concluída",
  "cancelada",
  "não compareceu",
];
const bookingStatuses: PublicBooking["status"][] = [
  "pendente",
  "confirmado",
  "recusado",
  "cancelado",
];
const activeSession = (session: Session) =>
  !["cancelada", "não compareceu"].includes(session.status);
const bookingOccupiesSlot = (status: PublicBooking["status"]) =>
  status === "pendente" || status === "confirmado";
const remaining = (slot: AvailabilitySlot) =>
  Math.max(0, slot.capacity - slot.reservedCount);
const emptySessionDraft = {
  projectId: "",
  startAt: "",
  endAt: "",
  status: "aguardando",
  realizedValue: "",
  notes: "",
};
const emptySlotDraft = {
  startAt: "",
  endTime: "",
  capacity: "1",
  label: "",
  active: true,
};

export function AgendaPage({ data }: { data: AdminData }) {
  const [sessionForm, setSessionForm] = useState(false);
  const [slotForm, setSlotForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [focusDay, setFocusDay] = useState(today());
  const [sessionDraft, setSessionDraft] = useState(emptySessionDraft);
  const [slotDraft, setSlotDraft] = useState(emptySlotDraft);
  const [editSession, setEditSession] = useState<Session | null>(null);
  const [editSlot, setEditSlot] = useState<AvailabilitySlot | null>(null);
  const [editBooking, setEditBooking] = useState<PublicBooking | null>(null);
  const [bookingDraft, setBookingDraft] = useState<{
    status: PublicBooking["status"];
    slotId: string;
  }>({ status: "pendente", slotId: "" });

  const shownSessions = data.sessions
    .filter((item) => localDateTime(item.startAt).startsWith(month))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const shownSlots = data.availabilitySlots
    .filter((item) => localDateTime(item.startAt).startsWith(month))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const shownBookings = data.publicBookings
    .filter(
      (item) =>
        item.status === "pendente" ||
        localDateTime(item.startAt).startsWith(month),
    )
    .sort((a, b) => {
      if (a.status === "pendente" && b.status !== "pendente") return -1;
      if (b.status === "pendente" && a.status !== "pendente") return 1;
      return a.startAt.localeCompare(b.startAt);
    });

  function closeAll() {
    setSessionForm(false);
    setSlotForm(false);
    setEditSession(null);
    setEditSlot(null);
    setEditBooking(null);
    setSessionDraft(emptySessionDraft);
    setSlotDraft(emptySlotDraft);
    setError("");
  }

  function openSession(session?: Session) {
    closeAll();
    if (session) {
      setEditSession(session);
      setSessionDraft({
        projectId: session.projectId,
        startAt: localDateTime(session.startAt),
        endAt: localDateTime(session.endAt),
        status: session.status,
        realizedValue: moneyValue(session.realizedValueCents),
        notes: session.notes,
      });
    }
    setSessionForm(true);
  }

  function openSlot(slot?: AvailabilitySlot) {
    closeAll();
    if (slot) {
      setEditSlot(slot);
      setSlotDraft({
        startAt: localDateTime(slot.startAt),
        endTime: localDateTime(slot.endAt).slice(11, 16),
        capacity: String(slot.capacity),
        label: slot.label,
        active: slot.active,
      });
    }
    setSlotForm(true);
  }

  function openBooking(booking: PublicBooking) {
    closeAll();
    setEditBooking(booking);
    setBookingDraft({ status: booking.status, slotId: booking.slotId });
  }

  async function saveSession(event: FormEvent) {
    event.preventDefault();
    setError("");
    const startAt = toIso(sessionDraft.startAt);
    const endAt = toIso(sessionDraft.endAt);
    if (startAt >= endAt)
      return setError("O fim precisa ser depois do início.");
    if (
      data.sessions.some(
        (item) =>
          item.id !== editSession?.id &&
          activeSession(item) &&
          item.startAt < endAt &&
          item.endAt > startAt,
      ) &&
      !["cancelada", "não compareceu"].includes(sessionDraft.status)
    ) {
      return setError(
        "Já existe uma sessão neste horário. Ajuste a agenda antes de salvar.",
      );
    }
    setBusy(true);
    try {
      const payload = {
        projectId: sessionDraft.projectId,
        startAt,
        endAt,
        status: sessionDraft.status,
        plannedMinutes: Math.round(
          (Date.parse(endAt) - Date.parse(startAt)) / 60000,
        ),
        actualMinutes: editSession?.actualMinutes || 0,
        realizedValueCents: moneyInput(sessionDraft.realizedValue),
        notes: sessionDraft.notes,
      };
      if (editSession) {
        await editRecord("sessions", editSession.id, {
          ...payload,
          history: [
            ...((editSession as Session & { history?: unknown[] }).history ||
              []),
            {
              startAt: editSession.startAt,
              endAt: editSession.endAt,
              changedAt: new Date().toISOString(),
            },
          ],
        });
      } else await createRecord("sessions", payload);
      closeAll();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveSlot(event: FormEvent) {
    event.preventDefault();
    setError("");
    const startAt = toIso(slotDraft.startAt);
    const endAt = toIso(
      `${slotDraft.startAt.slice(0, 10)}T${slotDraft.endTime}`,
    );
    const capacity = Number(slotDraft.capacity);
    if (startAt >= endAt)
      return setError("O fim precisa ser depois do início.");
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100)
      return setError("Informe de 1 a 100 vagas.");
    if (editSlot && capacity < editSlot.reservedCount)
      return setError(
        `Este horário já tem ${editSlot.reservedCount} reserva(s); a capacidade não pode ser menor.`,
      );
    if (
      editSlot &&
      editSlot.reservedCount > 0 &&
      (startAt !== editSlot.startAt || endAt !== editSlot.endAt)
    )
      return setError(
        "Este horário já possui reservas. Mova os agendamentos antes de alterar início ou fim.",
      );
    setBusy(true);
    try {
      const payload = {
        startAt,
        endAt,
        startAtMs: Date.parse(startAt),
        endAtMs: Date.parse(endAt),
        capacity,
        label: slotDraft.label.trim(),
        active: slotDraft.active,
      };
      if (editSlot) await editRecord("availabilitySlots", editSlot.id, payload);
      else
        await createRecord("availabilitySlots", {
          ...payload,
          reservedCount: 0,
          lastBookingId: "",
        });
      const slotDay = localDateTime(startAt).slice(0, 10);
      setMonth(slotDay.slice(0, 7));
      setFocusDay(slotDay);
      closeAll();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveBooking(event: FormEvent) {
    event.preventDefault();
    if (!editBooking) return;
    setBusy(true);
    setError("");
    try {
      await updatePublicBooking(editBooking, bookingDraft);
      const selectedSlot = data.availabilitySlots.find(
        (slot) => slot.id === bookingDraft.slotId,
      );
      const bookingDay = localDateTime(
        selectedSlot?.startAt || editBooking.startAt,
      ).slice(0, 10);
      setMonth(bookingDay.slice(0, 7));
      setFocusDay(bookingDay);
      closeAll();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function copyPublicLink() {
    setError("");
    try {
      await navigator.clipboard.writeText(
        `${location.origin}${location.pathname}#/agendar`,
      );
      setCopied(true);
    } catch {
      setError("Não foi possível copiar. Abra /#/agendar e copie a URL.");
    }
  }

  const selectableSlots = data.availabilitySlots
    .filter(
      (slot) =>
        slot.active &&
        slot.startAtMs > Date.now() &&
        (remaining(slot) > 0 || slot.id === editBooking?.slotId),
    )
    .sort((a, b) => a.startAt.localeCompare(b.startAt));

  function renderSlotEditor(inline = false) {
    return (
      <form
        className={inline ? "booking-inline-editor form-grid" : "form-grid"}
        onSubmit={saveSlot}
      >
        <Field label="Início *">
          <input
            type="datetime-local"
            required
            value={slotDraft.startAt}
            onChange={(event) =>
              setSlotDraft({ ...slotDraft, startAt: event.target.value })
            }
          />
        </Field>
        <Field label="Hora de término *">
          <input
            type="time"
            required
            value={slotDraft.endTime}
            onChange={(event) =>
              setSlotDraft({ ...slotDraft, endTime: event.target.value })
            }
          />
        </Field>
        <Field label="Quantidade de vagas *">
          <input
            type="number"
            min="1"
            max="100"
            step="1"
            required
            value={slotDraft.capacity}
            onChange={(event) =>
              setSlotDraft({ ...slotDraft, capacity: event.target.value })
            }
          />
        </Field>
        <Field label="Nome do horário" hint="Ex.: Consulta, sessão ou encaixe.">
          <input
            maxLength={80}
            value={slotDraft.label}
            onChange={(event) =>
              setSlotDraft({ ...slotDraft, label: event.target.value })
            }
          />
        </Field>
        <label className="check-row">
          <input
            type="checkbox"
            checked={slotDraft.active}
            onChange={(event) =>
              setSlotDraft({ ...slotDraft, active: event.target.checked })
            }
          />
          Visível no link público e aceitando novas solicitações
        </label>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        <FormActions busy={busy} cancel={closeAll} />
      </form>
    );
  }

  return (
    <>
      <PageTitle
        eyebrow="ATENDIMENTOS"
        title="Agenda"
        subtitle="Defina sua disponibilidade, acompanhe pedidos públicos e organize as sessões."
        action={
          <div className="button-row">
            <Button variant="secondary" onClick={() => openSlot()}>
              Disponibilizar horário
            </Button>
            <Button onClick={() => openSession()}>Nova sessão</Button>
          </div>
        }
      />

      <Section
        title="Link público de agendamento"
        action={
          <Button variant="secondary" onClick={copyPublicLink}>
            {copied ? "Link copiado" : "Copiar link"}
          </Button>
        }
      >
        <p>
          Compartilhe este endereço para a pessoa escolher somente entre os
          horários que ainda têm vagas.
        </p>
        <a className="break" href="#/agendar" target="_blank" rel="noreferrer">
          {location.origin}
          {location.pathname}#/agendar
        </a>
      </Section>

      {slotForm && !editSlot && (
        <Section title="Disponibilizar horário">{renderSlotEditor()}</Section>
      )}

      {sessionForm && (
        <Section title={editSession ? "Editar sessão" : "Nova sessão"}>
          <form className="form-grid" onSubmit={saveSession}>
            <Field label="Projeto *">
              <select
                required
                value={sessionDraft.projectId}
                onChange={(event) =>
                  setSessionDraft({
                    ...sessionDraft,
                    projectId: event.target.value,
                  })
                }
              >
                <option value="">Selecione</option>
                {data.projects
                  .filter((project) => project.status !== "cancelado")
                  .map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name} ·{" "}
                      {
                        data.clients.find(
                          (client) => client.id === project.clientId,
                        )?.name
                      }
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Início *">
              <input
                type="datetime-local"
                required
                value={sessionDraft.startAt}
                onChange={(event) =>
                  setSessionDraft({
                    ...sessionDraft,
                    startAt: event.target.value,
                  })
                }
              />
            </Field>
            <Field label="Fim *">
              <input
                type="datetime-local"
                required
                value={sessionDraft.endAt}
                onChange={(event) =>
                  setSessionDraft({
                    ...sessionDraft,
                    endAt: event.target.value,
                  })
                }
              />
            </Field>
            <Field label="Status">
              <select
                value={sessionDraft.status}
                onChange={(event) =>
                  setSessionDraft({
                    ...sessionDraft,
                    status: event.target.value,
                  })
                }
              >
                {sessionStatuses.map((status) => (
                  <option key={status}>{status}</option>
                ))}
              </select>
            </Field>
            <Field label="Valor realizado (R$)">
              <input
                type="number"
                step="0.01"
                min="0"
                value={sessionDraft.realizedValue}
                onChange={(event) =>
                  setSessionDraft({
                    ...sessionDraft,
                    realizedValue: event.target.value,
                  })
                }
              />
            </Field>
            <Field label="Notas">
              <textarea
                value={sessionDraft.notes}
                onChange={(event) =>
                  setSessionDraft({
                    ...sessionDraft,
                    notes: event.target.value,
                  })
                }
              />
            </Field>
            {error && (
              <p className="notice error" role="alert">
                {error}
              </p>
            )}
            <FormActions busy={busy} cancel={closeAll} />
          </form>
        </Section>
      )}

      <AgendaCalendar
        sessions={data.sessions}
        slots={data.availabilitySlots}
        bookings={data.publicBookings}
        month={month}
        focusDay={focusDay}
        setMonth={setMonth}
        onEditSession={openSession}
        onEditSlot={openSlot}
        onEditBooking={openBooking}
      />

      <Section title="Pedidos pelo link público">
        {shownBookings.length ? (
          <div className="list">
            {shownBookings.map((booking) => {
              const editing = editBooking?.id === booking.id;
              return (
                <div
                  className={`booking-request-item ${editing ? "editing" : ""}`}
                  key={booking.id}
                >
                  <div className="list-row">
                    <div>
                      <strong>
                        {dateTimeBR(booking.startAt)} · {booking.customerName}
                      </strong>
                      <span>
                        {booking.phone || booking.email || "Sem contato"}
                      </span>
                    </div>
                    <div className="row-end">
                      <Badge>{booking.status}</Badge>
                      <button
                        type="button"
                        className="icon-edit-button"
                        onClick={() =>
                          editing ? closeAll() : openBooking(booking)
                        }
                        aria-label={`Editar agendamento de ${booking.customerName}`}
                        aria-expanded={editing}
                        title="Editar agendamento"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M4 20h4L19 9l-4-4L4 16v4Zm9.6-13.6 4 4" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  {editing && (
                    <form
                      className="booking-inline-editor"
                      onSubmit={saveBooking}
                    >
                      {booking.notes && (
                        <p className="booking-inline-note">
                          <strong>Observações:</strong> {booking.notes}
                        </p>
                      )}
                      <div className="booking-inline-fields">
                        <Field label="Status">
                          <select
                            value={bookingDraft.status}
                            onChange={(event) =>
                              setBookingDraft({
                                ...bookingDraft,
                                status: event.target
                                  .value as PublicBooking["status"],
                              })
                            }
                          >
                            {bookingStatuses.map((status) => (
                              <option key={status}>{status}</option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Horário">
                          <select
                            required={bookingOccupiesSlot(bookingDraft.status)}
                            value={bookingDraft.slotId}
                            onChange={(event) =>
                              setBookingDraft({
                                ...bookingDraft,
                                slotId: event.target.value,
                              })
                            }
                          >
                            {!bookingOccupiesSlot(bookingDraft.status) && (
                              <option value="">Sem horário reservado</option>
                            )}
                            {selectableSlots.map((slot) => (
                              <option key={slot.id} value={slot.id}>
                                {dateTimeBR(slot.startAt)} ·{" "}
                                {slot.label || "Atendimento"} ·{" "}
                                {remaining(slot)} vaga(s)
                              </option>
                            ))}
                          </select>
                        </Field>
                      </div>
                      {error && (
                        <p className="notice error" role="alert">
                          {error}
                        </p>
                      )}
                      <FormActions
                        busy={busy}
                        cancel={closeAll}
                        label="Salvar agendamento"
                      />
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <Empty>Nenhum pedido público pendente ou neste mês.</Empty>
        )}
      </Section>

      <Section
        title="Horários disponibilizados"
        action={
          <Field label="Mês">
            <input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            />
          </Field>
        }
      >
        {shownSlots.length ? (
          <div className="list">
            {shownSlots.map((slot) => {
              const editing = editSlot?.id === slot.id;
              const ended = slot.startAtMs <= Date.now();
              return (
                <div
                  className={`booking-request-item ${editing ? "editing" : ""}`}
                  key={slot.id}
                >
                  <div className="list-row">
                    <div>
                      <strong>
                        {dateTimeBR(slot.startAt)} ·{" "}
                        {slot.label || "Atendimento"}
                      </strong>
                      <span>
                        {slot.reservedCount}/{slot.capacity} reservadas ·{" "}
                        {remaining(slot)} disponíveis
                      </span>
                    </div>
                    <div className="row-end">
                      <Badge>
                        {ended
                          ? "encerrado"
                          : slot.active
                            ? "público"
                            : "oculto"}
                      </Badge>
                      <button
                        type="button"
                        className="icon-edit-button"
                        onClick={() => (editing ? closeAll() : openSlot(slot))}
                        aria-label={`Editar horário de ${dateTimeBR(slot.startAt)}`}
                        aria-expanded={editing}
                        title="Editar horário"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M4 20h4L19 9l-4-4L4 16v4Zm9.6-13.6 4 4" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  {editing && renderSlotEditor(true)}
                </div>
              );
            })}
          </div>
        ) : (
          <Empty>Nenhum horário disponibilizado neste mês.</Empty>
        )}
      </Section>

      <Section title="Sessões internas">
        {shownSessions.length ? (
          <div className="list">
            {shownSessions.map((session) => {
              const project = data.projects.find(
                (item) => item.id === session.projectId,
              );
              const client = data.clients.find(
                (item) => item.id === project?.clientId,
              );
              return (
                <div className="list-row" key={session.id}>
                  <div>
                    <strong>
                      {dateTimeBR(session.startAt)} ·{" "}
                      {client?.name || "Cliente"}
                    </strong>
                    <span>
                      {project?.name || "Projeto"} ·{" "}
                      {brl(session.realizedValueCents)}
                    </span>
                  </div>
                  <div className="row-end">
                    <Badge>{session.status}</Badge>
                    <Button
                      variant="quiet"
                      onClick={() => openSession(session)}
                    >
                      Editar
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Empty>Nenhuma sessão neste mês.</Empty>
        )}
      </Section>
    </>
  );
}
