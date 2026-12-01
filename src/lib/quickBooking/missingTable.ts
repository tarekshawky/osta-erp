// True when the booking tables have not been created in the database yet (before "prisma db push" is run).
export const isMissingTable = (e: unknown) => !!e && typeof e === "object" && "code" in e && (e as { code: unknown }).code === "P2021";
