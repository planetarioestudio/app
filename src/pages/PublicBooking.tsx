import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button, Empty, Field } from "../components";
import { requestPublicBooking, watchAvailableSlots } from "../lib/data";
import type { AvailabilitySlot } from "../lib/types";
import { dateTimeBR, errorMessage } from "../lib/utils";
import fullLogo from "../assets/logotipo-completo.svg";

const remaining = (slot: AvailabilitySlot) =>
  Math.max(0, slot.capacity - slot.reservedCount);

export function PublicBookingPage() {
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [selectedDay, setSelectedDay] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [form, setForm] = useState({
    customerName: "",
    phone: "",
    notes: "",
  });

  useEffect(
    () =>
      watchAvailableSlots(
        (next) => {
          setSlots(next);
          setLoading(false);
        },
        (err) => {
          setError(errorMessage(err));
          setLoading(false);
        },
      ),
    [],
  );

  const available = useMemo(
    () =>
      slots.filter(
        (slot) => slot.startAtMs > Date.now() && remaining(slot) > 0,
      ),
    [slots],
  );
  const dayGroups = useMemo(() => {
    const groups = new Map<string, AvailabilitySlot[]>();
    available.forEach((slot) => {
      const day = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(slot.startAt));
      groups.set(day, [...(groups.get(day) || []), slot]);
    });
    return [...groups].map(([day, daySlots]) => ({ day, slots: daySlots }));
  }, [available]);

  useEffect(() => {
    if (!dayGroups.length) {
      setSelectedDay("");
      return;
    }
    if (!dayGroups.some((group) => group.day === selectedDay))
      setSelectedDay(dayGroups[0]!.day);
  }, [dayGroups, selectedDay]);

  const selectedDaySlots =
    dayGroups.find((group) => group.day === selectedDay)?.slots || [];
  const selected = available.find((slot) => slot.id === selectedId);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected) {
      setError("Selecione um horário disponível.");
      return;
    }
    if (!form.phone.trim()) {
      setError("Informe seu WhatsApp ou telefone para contato.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await requestPublicBooking(selected.id, { ...form, email: "" });
      setSuccess(
        `Pedido enviado para ${dateTimeBR(selected.startAt)}. O estúdio ainda vai confirmar o agendamento.`,
      );
      setSelectedId("");
      setForm({ customerName: "", phone: "", notes: "" });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="booking-public-shell">
      <header className="booking-public-header">
        <a className="brand brand-full" href="#/agendar">
          <img
            className="brand-lockup booking-lockup"
            src={fullLogo}
            alt="Planetário Estúdio"
          />
        </a>
        <span>Agendamento online</span>
      </header>
      <main className="booking-public-main">
        <div className="booking-public-intro">
          <h1>Agendador</h1>
          <p>
            Oi! Lembrando que eu ainda estou aprendendo, então os horários são
            limitados e as sessões possuem um valor de material de R$ 50,00,
            pago no dia pelo Pix. Selecione abaixo um horário disponível.
          </p>
        </div>

        {success && <p className="notice success">{success}</p>}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}

        <section className="panel booking-step">
          <div className="panel-head">
            <h2>1. Horários disponíveis</h2>
          </div>
          {loading ? (
            <p>Carregando horários…</p>
          ) : available.length ? (
            <div className="booking-slot-selector">
              <div className="booking-day-pills" aria-label="Escolha o dia">
                {dayGroups.map((group) => {
                  const reference = group.slots[0]!;
                  const date = new Date(reference.startAt);
                  return (
                    <button
                      type="button"
                      className={`booking-day-pill ${selectedDay === group.day ? "selected" : ""}`}
                      key={group.day}
                      onClick={() => {
                        setSelectedDay(group.day);
                        setSelectedId("");
                      }}
                      aria-pressed={selectedDay === group.day}
                    >
                      <strong>
                        {new Intl.DateTimeFormat("pt-BR", {
                          weekday: "short",
                          timeZone: "America/Sao_Paulo",
                        }).format(date)}
                      </strong>
                      <span>
                        {new Intl.DateTimeFormat("pt-BR", {
                          day: "2-digit",
                          month: "2-digit",
                          timeZone: "America/Sao_Paulo",
                        }).format(date)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="slot-time-list">
                {selectedDaySlots.map((slot) => (
                  <button
                    type="button"
                    className={`slot-time-option ${selectedId === slot.id ? "selected" : ""}`}
                    key={slot.id}
                    onClick={() => {
                      setSelectedId(slot.id);
                      setSuccess("");
                    }}
                    aria-pressed={selectedId === slot.id}
                  >
                    <span className="slot-time-main">
                      <strong>
                        {new Intl.DateTimeFormat("pt-BR", {
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "America/Sao_Paulo",
                        }).format(new Date(slot.startAt))}
                        {" – "}
                        {new Intl.DateTimeFormat("pt-BR", {
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "America/Sao_Paulo",
                        }).format(new Date(slot.endAt))}
                      </strong>
                      <span>{slot.label || "Atendimento"}</span>
                    </span>
                    <span className="slot-vacancies">
                      {remaining(slot)}{" "}
                      {remaining(slot) === 1 ? "vaga" : "vagas"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <Empty>
              Não há horários disponíveis agora. Volte em breve ou fale com o
              estúdio.
            </Empty>
          )}
        </section>

        <section className="panel booking-step">
          <div className="panel-head">
            <h2>2. Seus dados</h2>
          </div>
          <form className="form-grid" onSubmit={submit}>
            <Field label="Nome *">
              <input
                required
                maxLength={120}
                autoComplete="name"
                value={form.customerName}
                onChange={(event) =>
                  setForm({ ...form, customerName: event.target.value })
                }
              />
            </Field>
            <Field label="WhatsApp ou telefone *">
              <input
                type="tel"
                required
                maxLength={40}
                autoComplete="tel"
                value={form.phone}
                onChange={(event) =>
                  setForm({ ...form, phone: event.target.value })
                }
              />
            </Field>
            <Field
              label="Observações"
              hint="Opcional. Não inclua informações sensíveis de saúde."
            >
              <textarea
                maxLength={1000}
                value={form.notes}
                onChange={(event) =>
                  setForm({ ...form, notes: event.target.value })
                }
              />
            </Field>
            <div className="form-actions">
              <Button type="submit" disabled={busy || !selected}>
                {busy ? "Enviando…" : "Solicitar agendamento"}
              </Button>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
