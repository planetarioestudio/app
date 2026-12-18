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
import { createRecord, deleteClient, editRecord } from "../lib/data";
import type { AdminData, Client } from "../lib/types";
import {
  brl,
  dateTimeBR,
  errorMessage,
  moneyInput,
  normalize,
} from "../lib/utils";

const blank = {
  name: "",
  phone: "",
  email: "",
  instagram: "",
  birthDate: "",
  source: "",
  notes: "",
  active: true,
};

const blankProject = {
  name: "",
  description: "",
  style: "",
  bodyArea: "",
  price: "",
  estimatedMinutes: 60,
  notes: "",
};

export function ClientsPage({ data }: { data: AdminData }) {
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(false);
  const [value, setValue] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shown = data.clients
    .filter(
      (c) =>
        normalize(c.name).includes(normalize(search)) ||
        c.phone.includes(search),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await createRecord("clients", {
        ...value,
        name: value.name.trim(),
        searchName: normalize(value.name),
      });
      setValue(blank);
      setForm(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="RELACIONAMENTO"
        title="Clientes"
        subtitle="Cada pessoa tem um cadastro para reunir projetos e atendimentos."
        action={<Button onClick={() => setForm(true)}>Novo cliente</Button>}
      />
      {form && (
        <Section title="Novo cliente">
          <form onSubmit={save} className="form-grid">
            <Field label="Nome completo *">
              <input
                required
                maxLength={120}
                value={value.name}
                onChange={(e) => setValue({ ...value, name: e.target.value })}
              />
            </Field>
            <Field label="Telefone / WhatsApp">
              <input
                value={value.phone}
                onChange={(e) => setValue({ ...value, phone: e.target.value })}
              />
            </Field>
            <Field label="Email">
              <input
                type="email"
                value={value.email}
                onChange={(e) => setValue({ ...value, email: e.target.value })}
              />
            </Field>
            <Field label="Instagram">
              <input
                value={value.instagram}
                onChange={(e) =>
                  setValue({ ...value, instagram: e.target.value })
                }
              />
            </Field>
            <Field label="Nascimento">
              <input
                type="date"
                value={value.birthDate}
                onChange={(e) =>
                  setValue({ ...value, birthDate: e.target.value })
                }
              />
            </Field>
            <Field label="Origem do contato">
              <input
                value={value.source}
                onChange={(e) => setValue({ ...value, source: e.target.value })}
              />
            </Field>
            <Field label="Observações">
              <textarea
                value={value.notes}
                onChange={(e) => setValue({ ...value, notes: e.target.value })}
              />
            </Field>
            {error && <p className="notice error">{error}</p>}
            <FormActions busy={busy} cancel={() => setForm(false)} />
          </form>
        </Section>
      )}
      <Section
        title={`${shown.length} clientes`}
        action={
          <input
            className="search"
            placeholder="Buscar nome ou telefone"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar cliente"
          />
        }
      >
        {shown.length ? (
          <div className="list">
            {shown.map((c) => (
              <a key={c.id} className="list-row" href={`#/clientes/${c.id}`}>
                <div>
                  <strong>{c.name}</strong>
                  <span>{c.phone || c.email || "Sem contato cadastrado"}</span>
                </div>
                <Badge>{c.active ? "Ativo" : "Arquivado"}</Badge>
              </a>
            ))}
          </div>
        ) : (
          <Empty>Nenhum cliente encontrado.</Empty>
        )}
      </Section>
    </>
  );
}

export function ClientDetail({
  clientId,
  data,
}: {
  clientId: string;
  data: AdminData;
}) {
  const client = data.clients.find((c) => c.id === clientId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Client | null>(null);
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectDraft, setProjectDraft] = useState(blankProject);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!client) return <Empty>Cliente não encontrado.</Empty>;
  const projects = data.projects.filter((p) => p.clientId === clientId);
  const projectIds = new Set(projects.map((project) => project.id));
  const payments = data.payments.filter(
    (payment) => projectIds.has(payment.projectId) && !payment.voidedAt,
  );
  const combined = projects.reduce(
    (total, project) => total + project.priceCents,
    0,
  );
  const paid = payments.reduce(
    (total, payment) => total + payment.signedAmountCents,
    0,
  );
  const upcomingSessions = data.sessions
    .filter(
      (session) =>
        projectIds.has(session.projectId) &&
        new Date(session.startAt).getTime() >= Date.now() &&
        session.status !== "cancelada",
    )
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const submissions = data.anamneseSubmissions
    .filter((submission) => submission.clientId === clientId)
    .sort((a, b) => String(b.signedAt).localeCompare(String(a.signedAt)));
  const access = data.clientAccess.find(
    (item) => item.clientId === clientId && item.active,
  );
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      await editRecord("clients", clientId, {
        name: draft.name.trim(),
        searchName: normalize(draft.name),
        phone: draft.phone,
        email: draft.email,
        instagram: draft.instagram,
        birthDate: draft.birthDate,
        source: draft.source,
        notes: draft.notes,
        active: draft.active,
      });
      setEditing(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function createProject(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await createRecord("projects", {
        clientId,
        name: projectDraft.name.trim(),
        description: projectDraft.description,
        style: projectDraft.style,
        bodyArea: projectDraft.bodyArea,
        status: "ideia",
        priceCents: moneyInput(projectDraft.price),
        estimatedMinutes: Number(projectDraft.estimatedMinutes),
        notes: projectDraft.notes,
      });
      setProjectDraft(blankProject);
      setCreatingProject(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function removeClient() {
    const target = client;
    if (!target) return;
    if (
      !window.confirm(
        `Excluir permanentemente ${target.name} e todos os projetos, agendamentos, valores e anamneses vinculados? Esta ação não pode ser desfeita.`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await deleteClient(target, data);
      location.hash = "#/clientes";
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <a className="back-link" href="#/clientes">
        ← Clientes
      </a>
      <PageTitle
        eyebrow="CADASTRO"
        title={client.name}
        subtitle={client.phone || client.email || "Sem contato informado"}
        action={
          <div className="button-row">
            <Button
              variant="secondary"
              onClick={() => {
                setDraft(client);
                setEditing(true);
              }}
            >
              Editar cadastro
            </Button>
            <Button variant="danger" disabled={busy} onClick={removeClient}>
              Excluir cliente
            </Button>
          </div>
        }
      />
      <div className="stats-grid compact">
        <div className="stat-card">
          <span>Projetos</span>
          <strong>{projects.length}</strong>
        </div>
        <div className="stat-card">
          <span>Próximas sessões</span>
          <strong>{upcomingSessions.length}</strong>
        </div>
        <div className="stat-card">
          <span>Recebido</span>
          <strong>{brl(paid)}</strong>
        </div>
        <div className="stat-card">
          <span>Saldo</span>
          <strong>{brl(combined - paid)}</strong>
        </div>
      </div>
      <div className="two-col">
        <Section title="Dados do cliente">
          {editing && draft ? (
            <form className="form-grid" onSubmit={save}>
              <Field label="Nome">
                <input
                  required
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </Field>
              <Field label="Telefone">
                <input
                  value={draft.phone}
                  onChange={(e) =>
                    setDraft({ ...draft, phone: e.target.value })
                  }
                />
              </Field>
              <Field label="Email">
                <input
                  type="email"
                  value={draft.email}
                  onChange={(e) =>
                    setDraft({ ...draft, email: e.target.value })
                  }
                />
              </Field>
              <Field label="Instagram">
                <input
                  value={draft.instagram}
                  onChange={(e) =>
                    setDraft({ ...draft, instagram: e.target.value })
                  }
                />
              </Field>
              <Field label="Nascimento">
                <input
                  type="date"
                  value={draft.birthDate}
                  onChange={(e) =>
                    setDraft({ ...draft, birthDate: e.target.value })
                  }
                />
              </Field>
              <Field label="Origem">
                <input
                  value={draft.source}
                  onChange={(e) =>
                    setDraft({ ...draft, source: e.target.value })
                  }
                />
              </Field>
              <Field label="Observações">
                <textarea
                  value={draft.notes}
                  onChange={(e) =>
                    setDraft({ ...draft, notes: e.target.value })
                  }
                />
              </Field>
              <Field label="Ativo">
                <input
                  type="checkbox"
                  checked={draft.active}
                  onChange={(e) =>
                    setDraft({ ...draft, active: e.target.checked })
                  }
                />
              </Field>
              {error && <p className="notice error">{error}</p>}
              <FormActions busy={busy} cancel={() => setEditing(false)} />
            </form>
          ) : (
            <div className="detail-lines">
              <p>
                <span>Telefone</span>
                <strong>{client.phone || "—"}</strong>
              </p>
              <p>
                <span>Email</span>
                <strong>{client.email || "—"}</strong>
              </p>
              <p>
                <span>Instagram</span>
                <strong>{client.instagram || "—"}</strong>
              </p>
              <p>
                <span>Nascimento</span>
                <strong>
                  {client.birthDate
                    ? new Date(
                        `${client.birthDate}T12:00:00`,
                      ).toLocaleDateString("pt-BR")
                    : "—"}
                </strong>
              </p>
              <p>
                <span>Origem</span>
                <strong>{client.source || "—"}</strong>
              </p>
              <p>
                <span>Observações</span>
                <strong>{client.notes || "—"}</strong>
              </p>
            </div>
          )}
        </Section>
        <Section title="Acesso do cliente">
          {access ? (
            <>
              <div className="detail-lines">
                <p>
                  <span>Conta Google</span>
                  <strong>{access.verifiedGoogleEmail}</strong>
                </p>
                <p>
                  <span>Status</span>
                  <strong>Ativo</strong>
                </p>
              </div>
            </>
          ) : (
            <p>
              O acesso será criado automaticamente quando este cliente entrar
              com uma conta Google.
            </p>
          )}
        </Section>
      </div>
      {error && !editing && <p className="notice error">{error}</p>}
      <Section title="Próximos agendamentos">
        {upcomingSessions.length ? (
          <div className="list">
            {upcomingSessions.map((session) => {
              const project = projects.find(
                (item) => item.id === session.projectId,
              );
              return (
                <a
                  key={session.id}
                  className="list-row"
                  href={`#/projetos/${session.projectId}`}
                >
                  <div>
                    <strong>{dateTimeBR(session.startAt)}</strong>
                    <span>{project?.name || "Projeto"}</span>
                  </div>
                  <Badge>{session.status}</Badge>
                </a>
              );
            })}
          </div>
        ) : (
          <Empty>Nenhuma sessão futura para este cliente.</Empty>
        )}
      </Section>
      <Section
        title="Projetos deste cliente"
        action={
          <Button
            variant="secondary"
            onClick={() => setCreatingProject(!creatingProject)}
          >
            {creatingProject ? "Fechar" : "Novo projeto"}
          </Button>
        }
      >
        {creatingProject && (
          <form className="form-grid" onSubmit={createProject}>
            <Field label="Nome do projeto *">
              <input
                required
                value={projectDraft.name}
                onChange={(e) =>
                  setProjectDraft({ ...projectDraft, name: e.target.value })
                }
              />
            </Field>
            <Field label="Estilo">
              <input
                value={projectDraft.style}
                onChange={(e) =>
                  setProjectDraft({ ...projectDraft, style: e.target.value })
                }
              />
            </Field>
            <Field label="Região do corpo">
              <input
                value={projectDraft.bodyArea}
                onChange={(e) =>
                  setProjectDraft({ ...projectDraft, bodyArea: e.target.value })
                }
              />
            </Field>
            <Field label="Valor combinado (R$)">
              <input
                type="number"
                min="0"
                step="0.01"
                value={projectDraft.price}
                onChange={(e) =>
                  setProjectDraft({ ...projectDraft, price: e.target.value })
                }
              />
            </Field>
            <Field label="Minutos estimados">
              <input
                type="number"
                min="1"
                value={projectDraft.estimatedMinutes}
                onChange={(e) =>
                  setProjectDraft({
                    ...projectDraft,
                    estimatedMinutes: Number(e.target.value),
                  })
                }
              />
            </Field>
            <Field label="Descrição">
              <textarea
                value={projectDraft.description}
                onChange={(e) =>
                  setProjectDraft({
                    ...projectDraft,
                    description: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="Notas">
              <textarea
                value={projectDraft.notes}
                onChange={(e) =>
                  setProjectDraft({ ...projectDraft, notes: e.target.value })
                }
              />
            </Field>
            <FormActions
              busy={busy}
              label="Criar projeto"
              cancel={() => setCreatingProject(false)}
            />
          </form>
        )}
        {projects.length ? (
          <div className="list">
            {projects.map((p) => (
              <a key={p.id} className="list-row" href={`#/projetos/${p.id}`}>
                <div>
                  <strong>{p.name}</strong>
                  <span>{p.bodyArea || p.style || "Sem detalhes"}</span>
                </div>
                <span>{brl(p.priceCents)}</span>
              </a>
            ))}
          </div>
        ) : (
          <Empty>Nenhum projeto vinculado.</Empty>
        )}
      </Section>
      <div className="two-col">
        <Section
          title="Financeiro"
          action={<a href="#/financeiro">Abrir financeiro →</a>}
        >
          <div className="detail-lines">
            <p>
              <span>Valor dos projetos</span>
              <strong>{brl(combined)}</strong>
            </p>
            <p>
              <span>Total recebido</span>
              <strong>{brl(paid)}</strong>
            </p>
            <p>
              <span>Saldo em aberto</span>
              <strong>{brl(combined - paid)}</strong>
            </p>
          </div>
        </Section>
        <Section
          title="Anamnese"
          action={<a href={`#/clientes/${client.id}/anamneses`}>Ver ficha →</a>}
        >
          {submissions.length ? (
            <div className="detail-lines">
              <p>
                <span>Fichas recebidas</span>
                <strong>{submissions.length}</strong>
              </p>
              <p>
                <span>Revisão</span>
                <strong>
                  {data.anamneseReviews.some((review) =>
                    submissions.some(
                      (submission) => submission.id === review.id,
                    ),
                  )
                    ? "Com ficha revisada"
                    : "Pendente"}
                </strong>
              </p>
            </div>
          ) : (
            <Empty>Nenhuma anamnese recebida.</Empty>
          )}
        </Section>
      </div>
    </>
  );
}
