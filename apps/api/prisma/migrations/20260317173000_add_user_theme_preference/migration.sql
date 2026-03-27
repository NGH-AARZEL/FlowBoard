CREATE TYPE "ThemePreference" AS ENUM ('LIGHT', 'DARK');

ALTER TABLE "User"
ADD COLUMN "themePreference" "ThemePreference" NOT NULL DEFAULT 'LIGHT';
