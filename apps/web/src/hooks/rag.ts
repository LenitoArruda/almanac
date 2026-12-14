import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createRagText,
  deleteRagDocument,
  listRagDocuments,
  uploadRagFile,
} from "@/lib/api/rag";

export const ragKeys = {
  documents: () => ["rag", "documents"] as const,
};

export function useRagDocuments() {
  return useQuery({
    queryKey: ragKeys.documents(),
    queryFn: listRagDocuments,
    // The database is volatile: never trust a cached list for long.
    staleTime: 0,
  });
}

export function useIngestText() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: createRagText,
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ragKeys.documents() }),
  });
}

export function useIngestFile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: uploadRagFile,
    onSettled: () =>
      client.invalidateQueries({ queryKey: ragKeys.documents() }),
  });
}

export function useDeleteRagDocument() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: deleteRagDocument,
    onSettled: () =>
      client.invalidateQueries({ queryKey: ragKeys.documents() }),
  });
}
