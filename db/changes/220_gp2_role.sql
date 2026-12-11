-- 220_gp2_role.sql — GP2: a GP for Aidi Ventures' venture capital only (pitches, pipeline, portfolio, funds and LPs,
-- credit, VC analytics), with no access to the rest of Aidi OS. Safe to run again.
INSERT INTO core.roles (code, description) VALUES ('gp2', 'GP2: Aidi Ventures venture capital only (pitches, pipeline, portfolio, funds, credit)') ON CONFLICT (code) DO NOTHING;
