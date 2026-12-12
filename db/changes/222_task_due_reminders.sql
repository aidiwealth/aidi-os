-- 222_task_due_reminders.sql — a task's owner gets one email on the day it falls due; due_reminded_on records the due
-- date that was reminded, so moving the date sends a new reminder. Safe to run again.
ALTER TABLE core.tasks ADD COLUMN IF NOT EXISTS due_reminded_on date;
