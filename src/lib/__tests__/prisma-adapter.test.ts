import { describe, expect, it } from "vitest";
import { opcoesDoPool } from "../prisma-adapter";

describe("opcoesDoPool", () => {
  it("traduz o pool da URL de produção (socket do Cloud SQL)", () => {
    const url = "postgresql://app:s@localhost/obras?host=/cloudsql/p:r:i&connection_limit=5&pool_timeout=7&connect_timeout=5";
    expect(opcoesDoPool(url)).toEqual({ connectionString: url, max: 5, connectionTimeoutMillis: 7000 });
  });

  it("sem parâmetros (ou inválidos), fica no padrão do pg e 10 s de espera", () => {
    for (const url of [undefined, "postgresql://a:b@h/db", "postgresql://a:b@h/db?connection_limit=0&pool_timeout=x"]) {
      expect(opcoesDoPool(url)).toEqual({ connectionString: url, max: undefined, connectionTimeoutMillis: 10_000 });
    }
  });
});
