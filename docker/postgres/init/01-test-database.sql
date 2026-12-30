-- Runs once, when the volume is first created.
-- Tests use their own role, so PostgreSQL itself keeps them out of the development database.
\getenv test_password POSTGRES_TEST_PASSWORD

CREATE ROLE basvuru_test LOGIN PASSWORD :'test_password';
CREATE DATABASE basvuru_test OWNER basvuru_test;
REVOKE CONNECT ON DATABASE basvuru FROM PUBLIC;
