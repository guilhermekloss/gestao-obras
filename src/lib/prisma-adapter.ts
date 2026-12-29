import { PrismaPg } from "@prisma/adapter-pg";

// O driver pg ignora os parâmetros de pool da DATABASE_URL (connection_limit, pool_timeout), que o Terraform define:
// sem esta tradução cada instância abriria até 10 conexões e esperaria sem limite por uma vaga.
export function opcoesDoPool(url: string | undefined) {
  const parametros = new URLSearchParams(url?.split("?")[1] ?? "");
  const numero = (nome: string) => {
    const n = Number(parametros.get(nome));
    return Number.isInteger(n) && n > 0 ? n : undefined;
  };
  return {
    connectionString: url,
    max: numero("connection_limit"),
    // no pg o mesmo prazo vale para esperar vaga no pool e para conectar; 10 s era o padrão do Prisma 6
    connectionTimeoutMillis: (numero("pool_timeout") ?? 10) * 1000,
  };
}

export const criarAdapter = () => new PrismaPg(opcoesDoPool(process.env.DATABASE_URL));
