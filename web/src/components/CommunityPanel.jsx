import { useEffect, useState } from "react";

const box = { background: "#0f1215", color: "#e2e8f0", border: "1px solid #2a3038", borderRadius: 4, padding: 6, margin: 2 };

export default function CommunityPanel({ api, ticker }) {
  const [posts, setPosts] = useState([]);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [error, setError] = useState("");
  const fail = (e) => setError(e.response?.data?.detail || "Gagal terhubung ke server");
  const load = () => api.get(`/community/posts?ticker=${ticker}`).then((r) => { setPosts(r.data); setError(""); }).catch(fail);
  useEffect(() => { load(); }, []);

  const send = async () => {
    if (!text.trim()) return;
    try {
      await api.post("/community/posts", { ticker, text, parent_id: replyTo });
      setText("");
      setReplyTo(null);
      load();
    } catch (e) { fail(e); }
  };
  const row = (p, isReply) => (
    <div key={p.id} style={{ marginLeft: isReply ? 20 : 0, marginTop: 6 }}>
      <strong>{p.username}</strong> <span style={{ whiteSpace: "pre-wrap" }}>{p.text}</span>{" "}
      {!isReply && <button onClick={() => setReplyTo(p.id)}>Balas</button>}
      {p.mine && <button onClick={() => api.delete(`/community/posts/${p.id}`).then(load).catch(fail)}>Hapus</button>}
    </div>
  );

  return (
    <div>
      <input style={{ ...box, width: "70%" }} maxLength={500} value={text} onChange={(e) => setText(e.target.value)}
        placeholder={replyTo ? "Tulis balasan..." : `Pendapatmu tentang ${ticker}`} />
      <button onClick={send}>Kirim</button>
      {replyTo && <button onClick={() => setReplyTo(null)}>Batal balas</button>}
      <div style={{ color: "#f43f5e" }}>{error}</div>
      {posts.map((p) => <div key={p.id}>{row(p)}{p.replies.map((r) => row(r, true))}</div>)}
    </div>
  );
}
