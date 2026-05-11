import { useNavigate } from "react-router-dom";
import VocabReview from "@/features/vocab/components/vocab-review";

export default function VocabReviewPage() {
  const navigate = useNavigate();
  return <VocabReview onClose={() => navigate("/home")} />;
}
