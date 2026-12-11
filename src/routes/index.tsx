import { createFileRoute } from "@tanstack/react-router";
import { DiaryApp } from "@/components/diary-app";

export const Route = createFileRoute("/")({ component: DiaryApp });
