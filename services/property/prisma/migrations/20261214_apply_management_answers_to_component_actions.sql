-- Migration: apply förvaltningen's answers (2026-12-09) to the component action lists in
-- component_type_actions and component_subtype_actions.
-- See MIM-2391 / EPIC MIM-2064. Run manually against each environment, after
-- 20261209_add_outcome_to_component_actions.sql and 20261202_seed_component_actions.sql.
-- On a database seeded with the seed as changed in MIM-2391 it changes nothing.
--   - Slipning and Renovering become REPLACED.
--   - Installation is renamed Nyinstallation; Montering rows are deleted.
--   - The Väggar/Vägg type list gains Reparation, Bättringsmålning and Tapetsering.
--   - Every type outside Ytskikt (category name or SURFACE) gets Reparation, Byte and
--     Nyinstallation on its type list.
--   - Högskåp gets Byte enstaka lucka.
-- Safe to re-run: updates and deletes only touch rows still in the old state, inserts
-- skip rows that exist (WHERE NOT EXISTS).
-- Without the outcome column the batch fails to compile, so nothing changes.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

BEGIN TRANSACTION;

BEGIN TRY

  -- 1. Slipning and Renovering -> REPLACED
  UPDATE dbo.component_type_actions
  SET outcome = N'REPLACED'
  WHERE name IN (N'Slipning', N'Renovering') AND outcome <> N'REPLACED';

  UPDATE dbo.component_subtype_actions
  SET outcome = N'REPLACED'
  WHERE name IN (N'Slipning', N'Renovering') AND outcome <> N'REPLACED';

  -- 2. Installation -> Nyinstallation; the unique index on (owner, name) forbids both
  DELETE a
  FROM dbo.component_type_actions a
  WHERE a.name = N'Installation'
    AND EXISTS (
      SELECT 1 FROM dbo.component_type_actions n
      WHERE n.type_id = a.type_id AND n.name = N'Nyinstallation'
    );

  UPDATE dbo.component_type_actions
  SET name = N'Nyinstallation'
  WHERE name = N'Installation';

  DELETE a
  FROM dbo.component_subtype_actions a
  WHERE a.name = N'Installation'
    AND EXISTS (
      SELECT 1 FROM dbo.component_subtype_actions n
      WHERE n.subtype_id = a.subtype_id AND n.name = N'Nyinstallation'
    );

  UPDATE dbo.component_subtype_actions
  SET name = N'Nyinstallation'
  WHERE name = N'Installation';

  -- 3. Montering is gone
  DELETE FROM dbo.component_type_actions WHERE name = N'Montering';
  DELETE FROM dbo.component_subtype_actions WHERE name = N'Montering';

  -- 4. Wall type list
  INSERT INTO dbo.component_type_actions (type_id, name, outcome)
  SELECT t.id, v.name, v.outcome
  FROM dbo.component_types t
  CROSS JOIN (VALUES
    (N'Reparation', N'REPAIRED'),
    (N'Bättringsmålning', N'REPAIRED'),
    (N'Tapetsering', N'REPLACED')
  ) v (name, outcome)
  WHERE LTRIM(RTRIM(t.typeName)) IN (N'Väggar', N'Vägg')
    AND NOT EXISTS (
      SELECT 1 FROM dbo.component_type_actions a
      WHERE a.type_id = t.id AND a.name = v.name
    );

  -- 5. Basic list on every type outside Ytskikt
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

  -- 6. Högskåp
  INSERT INTO dbo.component_type_actions (type_id, name, outcome)
  SELECT t.id, N'Byte enstaka lucka', N'REPAIRED'
  FROM dbo.component_types t
  WHERE LTRIM(RTRIM(t.typeName)) = N'Högskåp'
    AND NOT EXISTS (
      SELECT 1 FROM dbo.component_type_actions a
      WHERE a.type_id = t.id AND a.name = N'Byte enstaka lucka'
    );

  COMMIT TRANSACTION;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;

-- Row counts per table and outcome
SELECT N'component_type_actions' AS [table], outcome, COUNT(*) AS [rows]
FROM dbo.component_type_actions
GROUP BY outcome
UNION ALL
SELECT N'component_subtype_actions', outcome, COUNT(*)
FROM dbo.component_subtype_actions
GROUP BY outcome
ORDER BY [table], outcome;


-- Rollback (run by hand if the migration must be undone; deletes every action list, seeded
-- or not, then run 20261202_seed_component_actions.sql as it was at commit 795f41731):
--   IF OBJECT_ID('dbo.component_subtype_actions') IS NOT NULL DELETE FROM dbo.component_subtype_actions;
--   IF OBJECT_ID('dbo.component_type_actions') IS NOT NULL DELETE FROM dbo.component_type_actions;
