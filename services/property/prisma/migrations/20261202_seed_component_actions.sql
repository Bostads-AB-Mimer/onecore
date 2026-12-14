-- Seed: action lists per component type, with subtype overrides.
-- Source: "20261023 Komponenter med åtgärd.xlsx", names merged per MIM-2283
-- (every "Byte <x>" -> Byte, every painting variant -> Målning), adjusted per MIM-2391 to
-- förvaltningen's answers (2026-12-09): Installation -> Nyinstallation, no Montering,
-- Slipning and Renovering REPLACED, a longer wall list, and Reparation, Byte and
-- Nyinstallation on every type outside Ytskikt.
-- A database seeded before MIM-2391 must run
-- 20261214_apply_management_answers_to_component_actions.sql afterwards.
-- See MIM-2283, MIM-2376, MIM-2391 / EPIC MIM-2064. Run manually after
-- 20261202_create_component_actions.sql and 20261209_add_outcome_to_component_actions.sql,
-- which adds the outcome column this seed writes.
-- Safe to re-run: rows that already exist are skipped (WHERE NOT EXISTS), so a rerun never
-- changes a stored outcome.
-- Rows match on the trimmed type name, not the category; @type_alias and @subtype_alias
-- map the sheet's names to the library's where they differ.
-- The last SELECT lists seed rows that matched no type or subtype; read it after running.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

DECLARE @seed TABLE (
  category      NVARCHAR(255) NOT NULL,
  type_name     NVARCHAR(255) NOT NULL,
  subtype_name  NVARCHAR(255) NULL,
  action_name   NVARCHAR(100) NOT NULL,
  outcome       NVARCHAR(20)  NOT NULL
);

INSERT INTO @seed (category, type_name, subtype_name, action_name, outcome) VALUES
  -- Type lists
  (N'Inredning', N'Högskåp', NULL, N'Byte', N'REPLACED'),
  (N'Inredning', N'Högskåp', NULL, N'Byte enstaka lucka', N'REPAIRED'),
  (N'Inredning', N'Högskåp', NULL, N'Reparation', N'REPAIRED'),
  (N'Inredning', N'Köksstommar', NULL, N'Byte', N'REPLACED'),
  (N'Inredning', N'Köksluckor', NULL, N'Byte', N'REPLACED'),
  (N'Inredning', N'Köksluckor', NULL, N'Byte enstaka lucka', N'REPAIRED'),
  (N'Inredning', N'Bänkskiva', NULL, N'Byte', N'REPLACED'),
  (N'Inredning', N'Bänkskiva', NULL, N'Reparation', N'REPAIRED'),
  (N'Inredning', N'Diskbänk', NULL, N'Byte', N'REPLACED'),
  (N'Inredning', N'Diskbänk', NULL, N'Reparation', N'REPAIRED'),
  (N'Inredning', N'Lägenhetsdörr', NULL, N'Byte', N'REPLACED'),
  (N'Inredning', N'Lägenhetsdörr', NULL, N'Reparation', N'REPAIRED'),
  (N'Inredning', N'Innedörr', NULL, N'Byte', N'REPLACED'),
  (N'Inredning', N'Innedörr', NULL, N'Reparation', N'REPAIRED'),
  (N'Ytskikt', N'Golv', NULL, N'Läggning', N'REPLACED'),
  (N'Ytskikt', N'Golv', NULL, N'Reparation', N'REPAIRED'),
  (N'Ytskikt', N'Väggar', NULL, N'Bättringsmålning', N'REPAIRED'),
  (N'Ytskikt', N'Väggar', NULL, N'Målning', N'REPLACED'),
  (N'Ytskikt', N'Väggar', NULL, N'Reparation', N'REPAIRED'),
  (N'Ytskikt', N'Väggar', NULL, N'Tapetsering', N'REPLACED'),
  (N'Ytskikt', N'Tak', NULL, N'Målning', N'REPLACED'),
  (N'Ytskikt', N'Tak', NULL, N'Reparation', N'REPAIRED'),
  (N'Sanitetsgods', N'Wc-stol', NULL, N'Byte', N'REPLACED'),
  (N'Sanitetsgods', N'Wc-stol', NULL, N'Reparation', N'REPAIRED'),
  (N'Sanitetsgods', N'Badkar', NULL, N'Byte', N'REPLACED'),
  (N'Sanitetsgods', N'Badkar', NULL, N'Reparation', N'REPAIRED'),
  (N'Sanitetsgods', N'Tvättställ', NULL, N'Byte', N'REPLACED'),
  (N'Sanitetsgods', N'Tvättställ', NULL, N'Reparation', N'REPAIRED'),
  (N'Inredning wc/dusch', N'Skåpinredning', NULL, N'Byte', N'REPLACED'),
  (N'Inredning wc/dusch', N'Skåpinredning', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Inredning wc/dusch', N'Skåpinredning', NULL, N'Reparation', N'REPAIRED'),
  (N'Inredning wc/dusch', N'Kommod', NULL, N'Byte', N'REPLACED'),
  (N'Inredning wc/dusch', N'Kommod', NULL, N'Reparation', N'REPAIRED'),
  (N'Inredning wc/dusch', N'Duschvägg', NULL, N'Byte', N'REPLACED'),
  (N'Inredning wc/dusch', N'Duschvägg', NULL, N'Reparation', N'REPAIRED'),
  (N'Inredning wc/dusch', N'Handdukstork', NULL, N'Byte', N'REPLACED'),
  (N'Inredning wc/dusch', N'Handdukstork', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Inredning wc/dusch', N'Handdukstork', NULL, N'Reparation', N'REPAIRED'),
  (N'Inredning wc/dusch', N'Tvättmaskin', NULL, N'Byte', N'REPLACED'),
  (N'Inredning wc/dusch', N'Tvättmaskin', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Inredning wc/dusch', N'Tvättmaskin', NULL, N'Reparation', N'REPAIRED'),
  (N'Inredning wc/dusch', N'Torktumlare', NULL, N'Byte', N'REPLACED'),
  (N'Inredning wc/dusch', N'Torktumlare', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Inredning wc/dusch', N'Torktumlare', NULL, N'Reparation', N'REPAIRED'),
  (N'VVS', N'Blandare tvättställ', NULL, N'Byte', N'REPLACED'),
  (N'VVS', N'Blandare tvättställ', NULL, N'Nyinstallation', N'REPLACED'),
  (N'VVS', N'Blandare tvättställ', NULL, N'Reparation', N'REPAIRED'),
  (N'VVS', N'Dusch- och Badkarsblandare', NULL, N'Byte', N'REPLACED'),
  (N'VVS', N'Dusch- och Badkarsblandare', NULL, N'Nyinstallation', N'REPLACED'),
  (N'VVS', N'Dusch- och Badkarsblandare', NULL, N'Reparation', N'REPAIRED'),
  (N'VVS', N'Blandare kök', NULL, N'Byte', N'REPLACED'),
  (N'VVS', N'Blandare kök', NULL, N'Nyinstallation', N'REPLACED'),
  (N'VVS', N'Blandare kök', NULL, N'Reparation', N'REPAIRED'),
  (N'Vitvaror', N'Diskmaskin', NULL, N'Byte', N'REPLACED'),
  (N'Vitvaror', N'Diskmaskin', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Vitvaror', N'Diskmaskin', NULL, N'Reparation', N'REPAIRED'),
  (N'Vitvaror', N'Spis', NULL, N'Byte', N'REPLACED'),
  (N'Vitvaror', N'Spis', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Vitvaror', N'Spis', NULL, N'Reparation', N'REPAIRED'),
  (N'Vitvaror', N'Kyl', NULL, N'Byte', N'REPLACED'),
  (N'Vitvaror', N'Kyl', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Vitvaror', N'Kyl', NULL, N'Reparation', N'REPAIRED'),
  (N'Vitvaror', N'Frys', NULL, N'Byte', N'REPLACED'),
  (N'Vitvaror', N'Frys', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Vitvaror', N'Frys', NULL, N'Reparation', N'REPAIRED'),
  (N'Vitvaror', N'Kyl/Frys kombiskåp', NULL, N'Byte', N'REPLACED'),
  (N'Vitvaror', N'Kyl/Frys kombiskåp', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Vitvaror', N'Kyl/Frys kombiskåp', NULL, N'Reparation', N'REPAIRED'),
  (N'Vitvaror', N'Mikrovågsugn', NULL, N'Byte', N'REPLACED'),
  (N'Vitvaror', N'Mikrovågsugn', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Vitvaror', N'Mikrovågsugn', NULL, N'Reparation', N'REPAIRED'),
  (N'Vitvaror', N'Köksfläkt', NULL, N'Byte', N'REPLACED'),
  (N'Vitvaror', N'Köksfläkt', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Vitvaror', N'Köksfläkt', NULL, N'Reparation', N'REPAIRED'),
  (N'Vitvaror', N'Spiskåpa', NULL, N'Byte', N'REPLACED'),
  (N'Vitvaror', N'Spiskåpa', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Vitvaror', N'Spiskåpa', NULL, N'Reparation', N'REPAIRED'),
  (N'Vitvaror', N'Kompaktkök', NULL, N'Byte', N'REPLACED'),
  (N'Vitvaror', N'Kompaktkök', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Vitvaror', N'Kompaktkök', NULL, N'Reparation', N'REPAIRED'),
  (N'Vitvaror', N'Inbyggnadsugn', NULL, N'Byte', N'REPLACED'),
  (N'Vitvaror', N'Inbyggnadsugn', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Vitvaror', N'Inbyggnadsugn', NULL, N'Reparation', N'REPAIRED'),
  (N'Installationer lägenhet', N'Jordfelsbrytare', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Installationer lägenhet', N'Brandvarnare', NULL, N'Byte', N'REPLACED'),
  (N'Installationer lägenhet', N'Eldstad', NULL, N'Byte', N'REPLACED'),
  (N'Installationer lägenhet', N'Eldstad', NULL, N'Nyinstallation', N'REPLACED'),
  (N'Installationer lägenhet', N'Eldstad', NULL, N'Reparation', N'REPAIRED'),
  (N'Installationer lägenhet', N'Eldstad', NULL, N'Sotning', N'REPAIRED'),
  -- Subtype overrides (replace the type list)
  (N'Ytskikt', N'Golv', N'Parkett', N'Läggning', N'REPLACED'),
  (N'Ytskikt', N'Golv', N'Parkett', N'Reparation', N'REPAIRED'),
  (N'Ytskikt', N'Golv', N'Parkett', N'Slipning', N'REPLACED'),
  (N'Ytskikt', N'Golv', N'Linoleum', N'Läggning', N'REPLACED'),
  (N'Ytskikt', N'Golv', N'Linoleum', N'Renovering', N'REPLACED'),
  (N'Ytskikt', N'Golv', N'Linoleum', N'Reparation', N'REPAIRED'),
  (N'Ytskikt', N'Väggar', N'Kakel', N'Läggning', N'REPLACED'),
  (N'Ytskikt', N'Väggar', N'Kakel', N'Reparation', N'REPAIRED');

DECLARE @type_alias TABLE (sheet_name NVARCHAR(255) NOT NULL, library_name NVARCHAR(255) NOT NULL);
INSERT INTO @type_alias (sheet_name, library_name) VALUES
  (N'Innedörr', N'Innerdörr'),
  (N'Väggar', N'Vägg'),
  (N'Kyl/Frys kombiskåp', N'Kombiskåp'),
  (N'Mikrovågsugn', N'Mikro'),
  (N'Inbyggnadsugn', N'Ugn');

DECLARE @subtype_alias TABLE (sheet_name NVARCHAR(255) NOT NULL, library_name NVARCHAR(255) NOT NULL);
INSERT INTO @subtype_alias (sheet_name, library_name) VALUES
  (N'Parkett', N'Läggning ekparkett'),
  (N'Parkett', N'Slipning/läggning parkett');

DECLARE @matched TABLE (
  type_name     NVARCHAR(255) NOT NULL,
  subtype_name  NVARCHAR(255) NULL,
  type_id       UNIQUEIDENTIFIER NOT NULL,
  subtype_id    UNIQUEIDENTIFIER NULL
);

INSERT INTO @matched (type_name, subtype_name, type_id, subtype_id)
SELECT DISTINCT s.type_name, s.subtype_name, t.id, st.id
FROM (SELECT DISTINCT type_name, subtype_name FROM @seed) s
JOIN dbo.component_types t
  ON LTRIM(RTRIM(t.typeName)) = s.type_name
  OR LTRIM(RTRIM(t.typeName)) IN (SELECT library_name FROM @type_alias WHERE sheet_name = s.type_name)
LEFT JOIN dbo.component_subtypes st
  ON s.subtype_name IS NOT NULL
 AND st.typeId = t.id
 AND (LTRIM(RTRIM(st.subTypeName)) = s.subtype_name
      OR LTRIM(RTRIM(st.subTypeName)) IN (SELECT library_name FROM @subtype_alias WHERE sheet_name = s.subtype_name))
WHERE s.subtype_name IS NULL OR st.id IS NOT NULL;

BEGIN TRANSACTION;

BEGIN TRY

  INSERT INTO dbo.component_type_actions (type_id, name, outcome)
  SELECT DISTINCT m.type_id, s.action_name, s.outcome
  FROM @seed s
  JOIN @matched m ON m.type_name = s.type_name AND m.subtype_name IS NULL
  WHERE s.subtype_name IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM dbo.component_type_actions a
      WHERE a.type_id = m.type_id AND a.name = s.action_name
    );

  INSERT INTO dbo.component_subtype_actions (subtype_id, name, outcome)
  SELECT DISTINCT m.subtype_id, s.action_name, s.outcome
  FROM @seed s
  JOIN @matched m ON m.type_name = s.type_name AND m.subtype_name = s.subtype_name
  WHERE s.subtype_name IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM dbo.component_subtype_actions a
      WHERE a.subtype_id = m.subtype_id AND a.name = s.action_name
    );

  -- Basic list on every type outside Ytskikt
  INSERT INTO dbo.component_type_actions (type_id, name, outcome)
  SELECT t.id, v.name, v.outcome
  FROM dbo.component_types t
  JOIN dbo.component_categories c ON c.id = t.categoryId
  CROSS JOIN (VALUES
    (N'Reparation', N'REPAIRED'),
    (N'Byte', N'REPLACED'),
    (N'Nyinstallation', N'REPLACED')
  ) v (name, outcome)
  WHERE LTRIM(RTRIM(c.categoryName)) <> N'Ytskikt'
    AND c.[type] <> N'SURFACE'
    AND NOT EXISTS (
      SELECT 1 FROM dbo.component_type_actions a
      WHERE a.type_id = t.id AND a.name = v.name
    );

  COMMIT TRANSACTION;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;

-- Seed rows that matched nothing in the library
SELECT s.category, s.type_name, s.subtype_name, s.action_name
FROM @seed s
WHERE NOT EXISTS (
  SELECT 1 FROM @matched m
  WHERE m.type_name = s.type_name
    AND (m.subtype_name = s.subtype_name OR (m.subtype_name IS NULL AND s.subtype_name IS NULL))
)
ORDER BY s.category, s.type_name, s.subtype_name, s.action_name;


-- Rollback (run by hand if the seed must be undone; deletes every action list, seeded or not):
--   IF OBJECT_ID('dbo.component_subtype_actions') IS NOT NULL DELETE FROM dbo.component_subtype_actions;
--   IF OBJECT_ID('dbo.component_type_actions') IS NOT NULL DELETE FROM dbo.component_type_actions;
