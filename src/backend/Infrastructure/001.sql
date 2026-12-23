CREATE TABLE IF NOT EXISTS household(id int primary key check(id=1), data jsonb not null);
INSERT INTO household VALUES (1,'{}') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS journal(at timestamptz default now(), operation text, detail text);
