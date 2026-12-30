import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { exigirPapel } from "@/lib/auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { LINK_DA_LINHA, ListaDeDados, type ColunaDados } from "@/components/lista-de-dados";
import { EditarFornecedorDialog } from "../fornecedor-dialogs";
import { DependenciaBadge } from "../dependencia-badge";
import { RegimeFornecedorBadge } from "../regime-badge";
import { AvisoRegimeCredito } from "@/components/credito-ibs-cbs";
import { calcularDependencia, PESOS } from "@/services/dependencia";
import { calcularCreditoDoFornecedor } from "@/services/tributacao/custo-efetivo-db";
import { regimeDoCrt } from "@/services/tributacao/ibs-cbs";
import { BP_TOTAL } from "@/services/rateio";
import { acumular } from "@/services/custos";
import { normalizarDescricao } from "@/services/materiais";
import { formatarMoeda, formatarData, formatarPercentBp } from "@/lib/format";
import type { TipoItem } from "@/generated/prisma/client";
import { ArrowLeft, AlertTriangle } from "lucide-react";

export const metadata: Metadata = { title: "Fornecedor" };

const TIPO_LABELS: Record<TipoItem, string> = {
  MATERIAL: "Materiais",
  SERVICO: "Serviços",
  FRETE: "Frete",
  ENCARGO: "Encargos",
};

export default async function FornecedorDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await exigirPapel("ADMIN", "ESCRITORIO");
  const { id } = await params;

  const [fornecedor, dependencia] = await Promise.all([
    prisma.fornecedor.findUnique({
      where: { id },
      include: {
        notas: {
          orderBy: { dataCompra: "desc" },
          include: {
            itens: true,
            rateios: { include: { obra: { select: { id: true, nome: true } } } },
            _count: { select: { itens: true } },
          },
        },
      },
    }),
    calcularDependencia(),
  ]);
  if (!fornecedor) notFound();
  // das notas já lidas (todos os itens): sem reler itens; regime da empresa em cache e classificações em memória
  const credito = await calcularCreditoDoFornecedor(fornecedor, fornecedor.notas);

  const dep = dependencia.get(fornecedor.id) ?? null;

  const gastoPorTipo = new Map<TipoItem, number>();
  // por nota (itens somados e depois rateados), como o resto do sistema: os centavos batem com o dashboard
  const nomeDaObra = new Map(fornecedor.notas.flatMap((n) => n.rateios.map((r) => [r.obraId, r.obra.nome] as const)));
  const gastoPorObra = new Map(
    [...acumular(fornecedor.notas, (_nota, r) => r.obraId)].map(([obraId, cents]) => [obraId, { nome: nomeDaObra.get(obraId) ?? "—", cents }]),
  );
  const itensExclusivos = new Map<string, { descricao: string; cents: number; qtde: number }>();

  for (const nota of fornecedor.notas) {
    for (const item of nota.itens) {
      gastoPorTipo.set(item.tipo, (gastoPorTipo.get(item.tipo) ?? 0) + item.totalCents);

      const chave = normalizarDescricao(item.descricao);
      if (dep?.descricoesExclusivas.has(chave)) {
        const atual = itensExclusivos.get(chave) ?? {
          descricao: item.descricao,
          cents: 0,
          qtde: 0,
        };
        atual.cents += item.totalCents;
        atual.qtde += 1;
        itensExclusivos.set(chave, atual);
      }
    }
  }

  const tipos = [...gastoPorTipo.entries()].sort((a, b) => b[1] - a[1]);
  const obras = [...gastoPorObra.values()].sort((a, b) => b.cents - a.cents);
  const exclusivos = [...itensExclusivos.values()].sort((a, b) => b.cents - a.cents);

  const colunasNotas: ColunaDados<(typeof fornecedor.notas)[number]>[] = [
    { id: "data", titulo: "Data", celula: (n) => formatarData(n.dataCompra) },
    {
      id: "documento",
      titulo: "Documento",
      papel: "titulo",
      celula: (n) => (
        <Link href={`/notas/${n.id}`} className={LINK_DA_LINHA}>
          {n.numero}
        </Link>
      ),
    },
    { id: "itens", titulo: "Itens", numerica: true, celula: (n) => n._count.itens },
    {
      id: "total",
      titulo: "Total",
      papel: "valor",
      numerica: true,
      celula: (n) => formatarMoeda(n.totalCents),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            render={<Link href="/fornecedores" aria-label="Voltar" />}
          >
            <ArrowLeft className="size-4" />
          </Button>
          <h1 className="text-2xl md:text-3xl">{fornecedor.nome}</h1>
          {dep && <RegimeFornecedorBadge regime={regimeDoCrt(dep.crt)} />}
          {dep && <DependenciaBadge nivel={dep.nivel} score={dep.score} />}
        </div>
        <EditarFornecedorDialog
          fornecedor={{
            id: fornecedor.id,
            nome: fornecedor.nome,
            cnpj: fornecedor.cnpj,
            fone: fornecedor.fone,
            obs: fornecedor.obs,
          }}
        />
      </div>

      {fornecedor.cnpj || fornecedor.fone ? (
        <p className="text-sm text-muted-foreground">
          {[fornecedor.cnpj, fornecedor.fone].filter(Boolean).join(" · ")}
        </p>
      ) : null}

      {!dep ? (
        <p className="text-muted-foreground">
          Nenhuma compra registrada para este fornecedor ainda.
        </p>
      ) : (
        <>
          <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
            <InfoCard titulo="Gasto total" valor={formatarMoeda(dep.gastoCents)} destaque />
            <InfoCard
              titulo="% do gasto da empresa"
              valor={formatarPercentBp(Math.round(dep.fatores.shareGasto * BP_TOTAL))}
              destaque
            />
            <InfoCard titulo="Lançamentos" valor={String(dep.numNotas)} />
            <InfoCard
              titulo={`Crédito de IBS/CBS (${credito.meses} meses)`}
              valor={credito.modo === "NOMINAL_PERIODO_TESTE" ? "Ainda sem crédito" : formatarMoeda(credito.creditoCents)}
            />
            <InfoCard
              titulo="Última compra"
              valor={dep.ultimaCompra ? formatarData(dep.ultimaCompra) : "—"}
            />
          </div>

          <div className="space-y-1 text-sm text-muted-foreground">
            <AvisoRegimeCredito regime={credito.regimeEmpresa} podeInformarRegime={user.role === "ADMIN"} />
            {credito.modo === "NOMINAL_PERIODO_TESTE" && (
              <p>Compras de antes de 2027 não geram crédito de IBS/CBS: o custo ainda é o preço da nota.</p>
            )}
            {credito.itensClassificacaoPendente > 0 && (
              <p>{credito.itensClassificacaoPendente} item(ns) com classificação tributária não reconhecida estão com crédito zerado até alguém conferir.</p>
            )}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Por que a dependência é {NIVEL_TEXTO[dep.nivel]}?</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <FatorBarra
                titulo="Concentração de gasto"
                descricao={`${formatarPercentBp(Math.round(dep.fatores.shareGasto * BP_TOTAL))} de tudo que a empresa comprou passou por este fornecedor.`}
                pontos={dep.componentes.concentracao}
                maximo={PESOS.concentracao}
              />
              <FatorBarra
                titulo="Exclusividade (fonte única)"
                descricao={`${formatarPercentBp(Math.round(dep.fatores.exclusividade * BP_TOTAL))} do que você compra dele são itens que nenhum outro fornecedor forneceu — ${formatarMoeda(dep.gastoExclusivoCents)}.`}
                pontos={dep.componentes.exclusividade}
                maximo={PESOS.exclusividade}
              />
              <FatorBarra
                titulo="Recência"
                descricao={
                  dep.ultimaCompra
                    ? `Última compra em ${formatarData(dep.ultimaCompra)}.`
                    : "Sem compras recentes."
                }
                pontos={dep.componentes.recencia}
                maximo={PESOS.recencia}
              />
              <FatorBarra
                titulo="Alcance nas obras"
                descricao={`${dep.obrasAtendidas} obra(s) dependem de material ou serviço deste fornecedor.`}
                pontos={dep.componentes.alcance}
                maximo={PESOS.alcance}
              />
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Gasto por tipo</CardTitle>
              </CardHeader>
              <CardContent>
                {tipos.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sem itens.</p>
                ) : (
                  <ul className="divide-y">
                    {tipos.map(([tipo, cents]) => (
                      <li key={tipo} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <span>{TIPO_LABELS[tipo]}</span>
                        <span className="font-medium">{formatarMoeda(cents)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Obras que dependem</CardTitle>
              </CardHeader>
              <CardContent>
                {obras.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sem rateio para obras.</p>
                ) : (
                  <ul className="divide-y">
                    {obras.map((o) => (
                      <li key={o.nome} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <span className="min-w-0 truncate">{o.nome}</span>
                        <span className="num shrink-0 font-medium">{formatarMoeda(o.cents)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          {exclusivos.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <AlertTriangle className="size-4 text-destructive" />
                  Itens de fonte única
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="mb-3 text-sm text-muted-foreground">
                  Itens que só este fornecedor forneceu até hoje — os que mais amarram você a ele.
                </p>
                <ul className="divide-y">
                  {exclusivos.slice(0, 15).map((item) => (
                    <li
                      key={item.descricao}
                      className="flex items-center justify-between gap-3 py-2 text-sm"
                    >
                      <span className="truncate">{item.descricao}</span>
                      <span className="shrink-0 font-medium">{formatarMoeda(item.cents)}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle>Compras ({fornecedor.notas.length})</CardTitle>
              <Button
                variant="outline"
                size="sm"
                render={<Link href={`/notas?fornecedor=${fornecedor.id}`} />}
              >
                Ver nas notas
              </Button>
            </CardHeader>
            <CardContent>
              {fornecedor.notas.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma nota fiscal.</p>
              ) : (
                <ListaDeDados
                  legenda="Últimas notas do fornecedor"
                  linhas={fornecedor.notas}
                  chave={(n) => n.id}
                  colunas={colunasNotas}
                />
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

const NIVEL_TEXTO = { ALTA: "alta", MEDIA: "média", BAIXA: "baixa" } as const;

function InfoCard({
  titulo,
  valor,
  destaque = false,
}: {
  titulo: string;
  valor: string;
  destaque?: boolean;
}) {
  return (
    <Card>
      <CardContent className="pt-4">
        <p className="text-xs text-muted-foreground">{titulo}</p>
        <p className={destaque ? "mt-1 text-lg font-semibold" : "mt-1 font-medium"}>{valor}</p>
      </CardContent>
    </Card>
  );
}

function FatorBarra({
  titulo,
  descricao,
  pontos,
  maximo,
}: {
  titulo: string;
  descricao: string;
  pontos: number;
  maximo: number;
}) {
  const pct = maximo > 0 ? Math.round((pontos / maximo) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">{titulo}</span>
        <span className="text-xs text-muted-foreground">
          {Math.round(pontos)} / {maximo} pts
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">{descricao}</p>
    </div>
  );
}
