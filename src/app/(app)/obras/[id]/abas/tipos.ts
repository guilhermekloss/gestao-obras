import type { Role } from "@/generated/prisma/client";
import type { ObraAutorizada } from "@/lib/auth";

export type AbaObraProps = {
  obra: ObraAutorizada;
  role: Role;
};
