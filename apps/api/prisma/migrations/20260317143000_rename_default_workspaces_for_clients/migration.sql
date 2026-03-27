UPDATE "Workspace" AS w
SET
    "name" = u."name",
    "description" = 'Espace principal de ' || u."name" || '.',
    "updatedAt" = CURRENT_TIMESTAMP
FROM "User" AS u
WHERE
    w."ownerId" = u."id"
    AND (
        w."name" = 'Espace personnel'
        OR w."description" LIKE 'Workspace principal de %'
    );
