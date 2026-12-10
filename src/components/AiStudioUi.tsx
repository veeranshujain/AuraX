import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Globe,
  Headphones,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { type AiModulesConfig, DEFAULT_AI_MODULES_CONFIG } from '../data/upgradeDefaults';
import { CustomerUser } from '../utils/storage';
import {
  type AiChatTurn,
  type AiDocumentRecord,
  type AiResearchCitation,
  type AiTranscriptRecord,
  TTS_SUPPORTED_LANGUAGES,
  TTS_SUPPORTED_VOICES,
  type TtsLanguage,
  type TtsVoiceOption,
  analyzeUserDocumentWithAi,
  deleteMyAiDocument,
  deleteMyAiTranscript,
  generateSpeechWithAi,
  listMyAiDocuments,
  listMyAiTranscripts,
  runAiAssistedResearch,
  sendAiSupportChat,
  transcribeUserAudioWithAi,
  uploadPrivateUserFileForAi,
} from '../utils/aiStudio';
import {
  InteractiveTiltSurface,
  RevealBlock,
  StaggerGrid,
  StaggerItem,
} from './CinematicMotion';

interface AiSupportChatbotDockProps {
  config?: AiModulesConfig;
  supportEmail: string;
  onNavigateSupport: () => void;
  hiddenWhenOverlayOpen?: boolean;
}

export const AiSupportChatbotDock: React.FC<AiSupportChatbotDockProps> = ({
  config = DEFAULT_AI_MODULES_CONFIG,
  supportEmail,
  onNavigateSupport,
  hiddenWhenOverlayOpen = false,
}) => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [turns, setTurns] = useState<AiChatTurn[]>([
    {
      role: 'model',
      text: 'Hello — I can help with AuraX catalog editions, formats, FAQs, 1:1 personal consultancy details, or checking your signed-in order unlock status.',
    },
  ]);

  if (!config.enabled || !config.chatbotEnabled || hiddenWhenOverlayOpen) {
    return null;
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    const nextHistory: AiChatTurn[] = [...turns, { role: 'user', text: trimmed }];
    setTurns(nextHistory);
    setInput('');
    setSending(true);

    const res = await sendAiSupportChat(trimmed, turns.slice(-8));
    setSending(false);
    if (!res.ok || !res.reply) {
      setTurns((prev) => [
        ...prev,
        {
          role: 'model',
          text:
            res.error ||
            `I could not reach the assistant right now. For direct help, open our Support Desk or email ${supportEmail}.`,
        },
      ]);
      return;
    }
    setTurns((prev) => [...prev, { role: 'model', text: res.reply! }]);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open AuraX Support AI"
        className="fixed bottom-4 right-4 z-[82] h-10 px-4 bg-[#171614] text-[#F4EFE4] border border-[#D8B66B]/65 shadow-xl lbl text-[10px] inline-flex items-center gap-2 cursor-pointer hover:bg-[var(--cobalt)] hover:border-[var(--cobalt)] hover:text-white transition-colors"
      >
        <MessageSquare className="w-3.5 h-3.5 text-[#E7C983]" />
        <span>Support AI</span>
      </button>
    );
  }

  return (
    <aside
      aria-label="AuraX Support Assistant"
      className="fixed bottom-4 right-4 z-[84] w-[calc(100vw-24px)] sm:w-[390px] max-h-[78vh] bg-[var(--sheet)] border border-[var(--rule)] shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3 bg-[#171614] text-[#F4EFE4] border-b border-[#D8B66B]/40 flex items-center justify-between gap-2">
        <div>
          <div className="lbl text-[9px] text-[#E7C983] flex items-center gap-1.5">
            <Sparkles className="w-3 h-3" />
            <span>AuraX Concierge</span>
          </div>
          <div className="font-serif-editorial text-lg leading-tight">Customer Support AI</div>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Minimize Support AI"
          className="w-7 h-7 border border-[#D8B66B]/45 bg-transparent text-[#F4EFE4] inline-flex items-center justify-center cursor-pointer hover:bg-[#D8B66B] hover:text-[#151412]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="px-3.5 py-2 bg-[var(--paper)] border-b border-[var(--rule-soft)] text-[11px] text-[var(--muted)] flex items-center justify-between gap-2">
        <span>Catalog, FAQs &amp; your verified order status</span>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onNavigateSupport();
          }}
          className="bg-transparent border-0 p-0 lbl text-[9px] text-[var(--cobalt)] underline cursor-pointer shrink-0"
        >
          Human Ticket
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 min-h-[220px]">
        {turns.map((turn, idx) => (
          <div
            key={idx}
            className={`p-3 text-[12.5px] leading-relaxed whitespace-pre-line ${
              turn.role === 'user'
                ? 'ml-6 bg-[var(--ink)] text-[var(--paper)] border border-[var(--ink)]'
                : 'mr-4 bg-[var(--paper)] text-[var(--ink)] border border-[var(--rule-soft)]'
            }`}
          >
            {turn.text}
          </div>
        ))}
        {sending && (
          <div className="mr-6 p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12px] text-[var(--muted)] inline-flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Checking catalog &amp; order details...</span>
          </div>
        )}
      </div>

      <form onSubmit={handleSend} className="p-3 bg-[var(--paper)] border-t border-[var(--rule-soft)] flex items-center gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about editions, orders, or consultancy..."
          aria-label="Ask Support AI"
          className="flex-1 h-9 px-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="h-9 px-3 bg-[var(--cobalt)] text-white border-0 lbl text-[9.5px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Send</span>
        </button>
      </form>
    </aside>
  );
};

interface AiWorkspaceSectionProps {
  config?: AiModulesConfig;
  user: CustomerUser | null;
  supportEmail?: string;
  onNavigateSupport?: () => void;
  onRequestLogin: () => void;
  onNotify?: (msg: string, tone?: 'info' | 'error') => void;
}

type WorkspaceToolId = 'SUPPORT' | 'RESEARCH' | 'DOCS' | 'AUDIO';

// Hidden tools are intentionally kept in code for future reintroduction
const SHOW_ARCHIVED_AI_TOOLS = false;

export const AiWorkspaceSection: React.FC<AiWorkspaceSectionProps> = ({
  config = DEFAULT_AI_MODULES_CONFIG,
  user,
  supportEmail = 'support@aurax.editions',
  onNavigateSupport,
  onRequestLogin,
  onNotify,
}) => {
  const availableCards = [
    ...(config.chatbotEnabled
      ? [
          {
            id: 'SUPPORT' as const,
            eyebrow: 'AuraX Concierge',
            title: 'Customer Support AI',
            description:
              'Instant answers on AuraX catalog editions, formats, FAQs, 1:1 consultancy details, and your signed-in order status.',
            actionLabel: 'Open Support AI',
            icon: MessageSquare,
          },
        ]
      : []),
    ...(SHOW_ARCHIVED_AI_TOOLS && config.researchEnabled
      ? [
          {
            id: 'RESEARCH' as const,
            eyebrow: 'Grounded Web Search',
            title: 'AI Research',
            description:
              'Research frameworks, study questions, and industry topics with verifiable web citations.',
            actionLabel: 'Open AI Research',
            icon: Globe,
          },
        ]
      : []),
    ...(SHOW_ARCHIVED_AI_TOOLS && config.documentAnalyzerEnabled
      ? [
          {
            id: 'DOCS' as const,
            eyebrow: 'Private File Insights',
            title: 'Document Analyzer',
            description:
              'Upload PDF, Word, Excel, or PowerPoint files to summarize key points, extract tables, or ask Q&A.',
            actionLabel: 'Open Document Analyzer',
            icon: FileSpreadsheet,
          },
        ]
      : []),
    ...(config.audioTranscriptionEnabled
      ? [
          {
            id: 'AUDIO' as const,
            eyebrow: 'AuraX AI Voice',
            title: 'Text-to-Audio',
            description:
              'Convert notes, scripts, or study summaries into natural studio speech with AuraX AI.',
            actionLabel: 'Open Text-to-Audio',
            icon: Volume2,
          },
        ]
      : []),
  ];

  const [activeTool, setActiveTool] = useState<WorkspaceToolId | null>(null);

  // Inline Customer Support AI State
  const [inlineChatInput, setInlineChatInput] = useState('');
  const [inlineChatSending, setInlineChatSending] = useState(false);
  const [inlineChatTurns, setInlineChatTurns] = useState<AiChatTurn[]>([
    {
      role: 'model',
      text: 'Hello — I can help with AuraX catalog editions, formats, FAQs, 1:1 personal consultancy details, or checking your signed-in order unlock status.',
    },
  ]);

  // Document Analyzer State (archived from visible UI)
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docMode, setDocMode] = useState<'summary' | 'tables' | 'qa'>('summary');
  const [docQuestion, setDocQuestion] = useState('');
  const [docLoading, setDocLoading] = useState(false);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<AiDocumentRecord[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<AiDocumentRecord | null>(null);

  // Audio Studio — Speech-to-Text (archived from visible UI) & Text-to-Audio State
  const [audioStudioTab, setAudioStudioTab] = useState<'STT' | 'TTS'>('TTS');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioLang, setAudioLang] = useState('auto');
  const [audioLoading, setAudioLoading] = useState(false);
  const [deletingTranscriptId, setDeletingTranscriptId] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<AiTranscriptRecord[]>([]);
  const [selectedTranscript, setSelectedTranscript] = useState<AiTranscriptRecord | null>(null);

  // Text-to-Audio State (backend speech synthesis model)
  const [ttsText, setTtsText] = useState('');
  const [ttsVoice, setTtsVoice] = useState<TtsVoiceOption['id']>('Kore');
  const [ttsLanguage, setTtsLanguage] = useState<TtsLanguage>('English');
  const [ttsLoading, setTtsLoading] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [ttsResult, setTtsResult] = useState<{
    audioUrl: string;
    mimeType: string;
    voice: string;
    language: string;
    model: string;
  } | null>(null);

  // Research State
  const [researchTopic, setResearchTopic] = useState('');
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [researchResult, setResearchResult] = useState<{
    summary: string;
    citations: AiResearchCitation[];
  } | null>(null);

  useEffect(() => {
    if (activeTool && !availableCards.some((c) => c.id === activeTool)) {
      setActiveTool(availableCards[0]?.id || null);
    }
  }, [activeTool, availableCards]);

  useEffect(() => {
    if (!user?.id) {
      setDocuments([]);
      setTranscripts([]);
      setSelectedDoc(null);
      setSelectedTranscript(null);
      setTtsResult(null);
      return;
    }
    if (!SHOW_ARCHIVED_AI_TOOLS) {
      return;
    }
    void listMyAiDocuments().then((res) => {
      if (res.ok && res.documents) {
        setDocuments(res.documents);
        if (res.documents[0]) setSelectedDoc((prev) => prev || res.documents![0]);
      }
    });
    void listMyAiTranscripts().then((res) => {
      if (res.ok && res.transcripts) {
        setTranscripts(res.transcripts);
        if (res.transcripts[0]) setSelectedTranscript((prev) => prev || res.transcripts![0]);
      }
    });
  }, [user?.id]);

  useEffect(() => {
    const activeUrl = ttsResult?.audioUrl;
    return () => {
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [ttsResult?.audioUrl]);

  if (!config.enabled || availableCards.length === 0) return null;

  const handleSelectTool = (toolId: WorkspaceToolId) => {
    setActiveTool(toolId);
    window.setTimeout(() => {
      document.getElementById('ai-workspace-panel')?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }, 40);
  };

  const handleInlineSupportSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inlineChatInput.trim();
    if (!trimmed || inlineChatSending) return;

    const nextHistory: AiChatTurn[] = [...inlineChatTurns, { role: 'user', text: trimmed }];
    setInlineChatTurns(nextHistory);
    setInlineChatInput('');
    setInlineChatSending(true);

    const res = await sendAiSupportChat(trimmed, inlineChatTurns.slice(-8));
    setInlineChatSending(false);
    if (!res.ok || !res.reply) {
      setInlineChatTurns((prev) => [
        ...prev,
        {
          role: 'model',
          text:
            res.error ||
            `I could not reach AuraX AI right now. For direct help, open our Support Desk or email ${supportEmail}.`,
        },
      ]);
      return;
    }
    setInlineChatTurns((prev) => [...prev, { role: 'model', text: res.reply! }]);
  };

  const handleAnalyzeDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (docLoading) return;
    setDocError(null);
    if (!user?.id) {
      onRequestLogin();
      return;
    }
    if (!docFile) {
      setDocError('Select a PDF, Word (.docx), Excel (.xlsx/.csv), or PowerPoint (.pptx) file.');
      return;
    }
    if (docFile.size > 15 * 1024 * 1024) {
      setDocError('Maximum supported file size is 15 MB.');
      return;
    }
    if (docMode === 'qa' && !docQuestion.trim()) {
      setDocError('Enter a question to ask about your document.');
      return;
    }

    setDocLoading(true);
    const up = await uploadPrivateUserFileForAi(user.id, docFile);
    if (!up.ok || !up.storagePath) {
      setDocLoading(false);
      setDocError(up.error || 'Private upload failed.');
      return;
    }

    const res = await analyzeUserDocumentWithAi({
      storagePath: up.storagePath,
      fileName: docFile.name,
      mode: docMode,
      question: docMode === 'qa' ? docQuestion.trim() : undefined,
    });
    setDocLoading(false);
    if (!res.ok || !res.document) {
      setDocError(res.error || 'Document analysis failed.');
      return;
    }
    setDocuments((prev) => [res.document!, ...prev]);
    setSelectedDoc(res.document);
    setDocFile(null);
    onNotify?.(`Analyzed "${res.document.file_name}".`);
  };

  const handleDeleteDoc = async (id: string) => {
    if (deletingDocId) return;
    setDeletingDocId(id);
    const res = await deleteMyAiDocument(id);
    setDeletingDocId(null);
    if (!res.ok) {
      onNotify?.(res.error || 'Failed to delete document record.', 'error');
      return;
    }
    setDocuments((prev) => prev.filter((d) => d.id !== id));
    if (selectedDoc?.id === id) setSelectedDoc(null);
    onNotify?.('Private document analysis deleted.');
  };

  const handleTranscribeAudio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (audioLoading) return;
    setAudioError(null);
    if (!user?.id) {
      onRequestLogin();
      return;
    }
    if (!audioFile) {
      setAudioError('Choose an audio file (.mp3, .wav, .m4a, .ogg, .webm).');
      return;
    }
    if (audioFile.size > 15 * 1024 * 1024) {
      setAudioError('Audio file exceeds 15 MB upload limit.');
      return;
    }

    setAudioLoading(true);
    const up = await uploadPrivateUserFileForAi(user.id, audioFile);
    if (!up.ok || !up.storagePath) {
      setAudioLoading(false);
      setAudioError(up.error || 'Private audio upload failed.');
      return;
    }

    const res = await transcribeUserAudioWithAi({
      storagePath: up.storagePath,
      fileName: audioFile.name,
      mimeType: audioFile.type || 'audio/mpeg',
      language: audioLang,
    });
    setAudioLoading(false);
    if (!res.ok || !res.transcript) {
      setAudioError(res.error || 'Audio transcription failed.');
      return;
    }
    setTranscripts((prev) => [res.transcript!, ...prev]);
    setSelectedTranscript(res.transcript);
    setAudioFile(null);
    onNotify?.(`Transcribed "${res.transcript.file_name}".`);
  };

  const handleDeleteTranscript = async (id: string) => {
    if (deletingTranscriptId) return;
    setDeletingTranscriptId(id);
    const res = await deleteMyAiTranscript(id);
    setDeletingTranscriptId(null);
    if (!res.ok) {
      onNotify?.(res.error || 'Failed to delete transcript.', 'error');
      return;
    }
    setTranscripts((prev) => prev.filter((t) => t.id !== id));
    if (selectedTranscript?.id === id) setSelectedTranscript(null);
    onNotify?.('Audio transcript removed.');
  };

  const handleGenerateSpeech = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ttsLoading) return;
    setTtsError(null);
    if (!user?.id) {
      onRequestLogin();
      return;
    }
    const trimmed = ttsText.trim();
    if (!trimmed) {
      setTtsError('Enter or paste text to generate speech audio.');
      return;
    }
    if (trimmed.length > 2500) {
      setTtsError('Text exceeds the 2,500-character limit per generation.');
      return;
    }

    setTtsLoading(true);
    const res = await generateSpeechWithAi({
      text: trimmed,
      voice: ttsVoice,
      language: ttsLanguage,
    });
    setTtsLoading(false);

    if (!res.ok || !res.audioBase64) {
      setTtsError(res.error || 'Speech generation failed.');
      return;
    }

    const binStr = window.atob(res.audioBase64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i += 1) {
      bytes[i] = binStr.charCodeAt(i);
    }
    const mimeType = res.mimeType || 'audio/wav';
    const blob = new Blob([bytes], { type: mimeType });
    const audioUrl = URL.createObjectURL(blob);

    setTtsResult({
      audioUrl,
      mimeType,
      voice: res.voice || ttsVoice,
      language: res.language || ttsLanguage,
      model: res.model || 'gemini-3.8-flash-lite-tts',
    });
    onNotify?.(`Generated ${res.voice || ttsVoice} voice audio.`);
  };

  const downloadGeneratedSpeech = () => {
    if (!ttsResult) return;
    const ext = ttsResult.mimeType.includes('mpeg') ? 'mp3' : 'wav';
    const a = document.createElement('a');
    a.href = ttsResult.audioUrl;
    a.download = `aurax-voice-${ttsResult.voice.toLowerCase()}-${Date.now()}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleRunResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (researchLoading) return;
    setResearchError(null);
    if (!researchTopic.trim()) {
      setResearchError('Enter a topic or question to research.');
      return;
    }
    setResearchLoading(true);
    const res = await runAiAssistedResearch(researchTopic.trim());
    setResearchLoading(false);
    if (!res.ok || !res.summary) {
      setResearchError(res.error || 'Research request could not be completed.');
      return;
    }
    setResearchResult({
      summary: res.summary,
      citations: res.citations || [],
    });
  };

  const downloadTranscriptTxt = (item: AiTranscriptRecord) => {
    const blob = new Blob([item.transcript_text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${item.file_name.replace(/\.[^.]+$/, '')}-transcript.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const activeCardMeta = availableCards.find((c) => c.id === activeTool) || null;

  return (
    <section
      id="ai-workspace"
      aria-label="AI Workspace"
      className="bg-[#151412] text-[#F4EFE4] border-y border-[#D8B66B]/30 py-20"
    >
      <div className="max-w-[1380px] mx-auto px-5 sm:px-8 space-y-10">
        {/* Independent Section Header */}
        <RevealBlock>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-8 border-b border-[#D8B66B]/25">
            <div className="max-w-2xl">
              <p className="lbl text-[#D8B66B] mb-2 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>AuraX AI Suite</span>
              </p>
              <h2 className="font-serif-editorial text-4xl sm:text-5xl tracking-tight leading-none m-0 text-[#F4EFE4]">
                AI Workspace
              </h2>
              <p className="text-[15px] leading-relaxed text-[#C8C0B0] mt-3 mb-0">
                Intelligent AuraX AI tools for instant catalog support and natural voice audio.
              </p>
            </div>
            <div className="lbl text-[9.5px] text-[#E7C983] border border-[#D8B66B]/35 bg-[#100F0D] px-3.5 py-2 self-start lg:self-end">
              AuraX AI Workspace · Paid Editions Protected
            </div>
          </div>
        </RevealBlock>

        {/* Active AuraX AI Tool Cards */}
        <StaggerGrid
          className={`grid grid-cols-1 ${
            availableCards.length >= 2 ? 'md:grid-cols-2' : 'max-w-2xl'
          } gap-5`}
        >
          {availableCards.map((card) => {
            const Icon = card.icon;
            const isSelected = activeTool === card.id;
            return (
              <StaggerItem key={card.id} className="h-full">
                <InteractiveTiltSurface isPremium className="h-full">
                  <button
                    type="button"
                    aria-expanded={isSelected}
                    onClick={() => handleSelectTool(card.id)}
                    className={`w-full h-full text-left p-6 border transition-all duration-200 flex flex-col justify-between gap-6 cursor-pointer group ${
                      isSelected
                        ? 'bg-[#221F1A] border-[#E7C983] shadow-[0_20px_42px_-22px_rgba(216,182,107,0.55)]'
                        : 'bg-[#1B1916] border-[#D8B66B]/25 hover:border-[#D8B66B] hover:-translate-y-0.5'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="w-10 h-10 bg-[#100F0D] border border-[#D8B66B]/40 text-[#E7C983] inline-flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="lbl text-[9px] text-[#D8B66B]">{card.eyebrow}</span>
                      </div>
                      <h3 className="font-serif-editorial text-2xl sm:text-[26px] text-[#F4EFE4] m-0 mt-5 leading-tight group-hover:text-[#E7C983] transition-colors">
                        {card.title}
                      </h3>
                      <p className="text-[13.5px] leading-relaxed text-[#C8C0B0] m-0 mt-2.5">
                        {card.description}
                      </p>
                    </div>

                    <div className="w-full pt-4 border-t border-[#D8B66B]/20 flex items-center justify-between gap-3">
                      <span
                        className={`lbl text-[10px] inline-flex items-center gap-1.5 ${
                          isSelected ? 'text-[#F4EFE4]' : 'text-[#E7C983]'
                        }`}
                      >
                        {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#E7C983]" />}
                        <span>{isSelected ? 'Workspace Active' : card.actionLabel}</span>
                      </span>
                      <ArrowRight
                        className={`w-3.5 h-3.5 text-[#E7C983] transition-transform ${
                          isSelected ? 'rotate-90' : 'group-hover:translate-x-1'
                        }`}
                      />
                    </div>
                  </button>
                </InteractiveTiltSurface>
              </StaggerItem>
            );
          })}
        </StaggerGrid>

        {/* Opened Tool Workspace Interface */}
        {activeTool && activeCardMeta && (
          <div
            id="ai-workspace-panel"
            role="region"
            aria-label={`${activeCardMeta.title} Tool Interface`}
            className="bg-[var(--paper)] text-[var(--ink)] border border-[#D8B66B]/60 p-5 sm:p-8 shadow-2xl space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--rule)]">
              <div>
                <div className="lbl text-[9.5px] text-[var(--cobalt)]">{activeCardMeta.eyebrow}</div>
                <h3 className="font-serif-editorial text-2xl sm:text-3xl m-0 mt-1">
                  {activeCardMeta.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveTool(null)}
                className="h-8 px-3 bg-transparent border border-[var(--rule-soft)] text-[var(--ink)] lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--ink)]"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close Tool</span>
              </button>
            </div>

            {/* Customer Support AI Workspace Interface */}
            {activeTool === 'SUPPORT' && config.chatbotEnabled && (
              <div className="bg-[var(--sheet)] border border-[var(--rule)] p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--rule-soft)]">
                  <p className="text-[12.5px] text-[var(--muted)] m-0">
                    Ask AuraX AI about editions, formats, FAQs, 1:1 consultancy, or your signed-in order status.
                  </p>
                  {onNavigateSupport && (
                    <button
                      type="button"
                      onClick={onNavigateSupport}
                      className="bg-transparent border-0 p-0 lbl text-[9.5px] text-[var(--cobalt)] underline cursor-pointer shrink-0"
                    >
                      Human Support Ticket
                    </button>
                  )}
                </div>

                <div className="max-h-[340px] overflow-y-auto space-y-2.5 pr-1">
                  {inlineChatTurns.map((turn, idx) => (
                    <div
                      key={idx}
                      className={`p-3.5 text-[13px] leading-relaxed whitespace-pre-line ${
                        turn.role === 'user'
                          ? 'ml-8 bg-[var(--ink)] text-[var(--paper)] border border-[var(--ink)]'
                          : 'mr-6 bg-[var(--paper)] text-[var(--ink)] border border-[var(--rule-soft)]'
                      }`}
                    >
                      {turn.text}
                    </div>
                  ))}
                  {inlineChatSending && (
                    <div className="mr-6 p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] text-[var(--muted)] inline-flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>AuraX AI is checking catalog &amp; order details...</span>
                    </div>
                  )}
                </div>

                <form onSubmit={handleInlineSupportSend} className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-[var(--rule-soft)]">
                  <input
                    type="text"
                    value={inlineChatInput}
                    onChange={(e) => setInlineChatInput(e.target.value)}
                    placeholder="Ask AuraX AI about editions, orders, or consultancy..."
                    aria-label="Ask AuraX Customer Support AI"
                    className="flex-1 h-10 px-3.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13.5px] text-[var(--ink)] focus:border-[var(--cobalt)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={inlineChatSending || !inlineChatInput.trim()}
                    className="h-10 px-5 bg-[var(--cobalt)] text-white border-0 lbl text-[10px] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--ink)] transition-colors disabled:opacity-50 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>
                </form>
              </div>
            )}

            {/* AI-Assisted Research Interface (archived from visible UI) */}
            {SHOW_ARCHIVED_AI_TOOLS && activeTool === 'RESEARCH' && config.researchEnabled && (
              <div className="space-y-6">
                <form
                  onSubmit={handleRunResearch}
                  className="bg-[var(--sheet)] border border-[var(--rule)] p-5 sm:p-6 space-y-4"
                >
                  <p className="text-[13px] text-[var(--muted)] m-0 leading-relaxed">
                    Research frameworks, study questions, or background topics with Google Search grounding and verifiable web citations.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="text"
                      value={researchTopic}
                      onChange={(e) => {
                        setResearchTopic(e.target.value);
                        if (researchError) setResearchError(null);
                      }}
                      placeholder="Enter a research topic, concept, or factual comparison..."
                      aria-label="AI Research topic"
                      className="flex-1 h-10 px-3.5 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13.5px] text-[var(--ink)] focus:border-[var(--cobalt)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={researchLoading}
                      className="h-10 px-6 bg-[var(--cobalt)] text-white border-0 lbl text-[10px] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60 shrink-0"
                    >
                      {researchLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Globe className="w-3.5 h-3.5" />
                      )}
                      <span>{researchLoading ? 'Researching...' : 'Run Research'}</span>
                    </button>
                  </div>
                  {researchError && (
                    <div
                      role="alert"
                      className="p-3 bg-[var(--paper)] border border-[var(--vermilion)]/45 text-[12.5px] text-[var(--vermilion)]"
                    >
                      {researchError}
                    </div>
                  )}
                </form>

                {researchResult && (
                  <div className="bg-[var(--sheet)] border border-[var(--rule)] p-6 space-y-5">
                    <div className="text-[14px] leading-relaxed text-[var(--ink)] whitespace-pre-line">
                      {researchResult.summary}
                    </div>
                    <div className="pt-4 border-t border-[var(--rule-soft)] space-y-2">
                      <div className="lbl text-[9.5px] text-[var(--cobalt)]">
                        Verified Grounding Sources ({researchResult.citations.length})
                      </div>
                      {researchResult.citations.length === 0 ? (
                        <p className="text-[12px] text-[var(--muted)] m-0">
                          No external web citations were returned for this query.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {researchResult.citations.map((cit, idx) => (
                            <a
                              key={`${cit.url}-${idx}`}
                              href={cit.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] hover:border-[var(--cobalt)] no-underline flex items-center justify-between gap-2"
                            >
                              <span className="text-[12.5px] text-[var(--ink)] truncate">
                                {cit.title || cit.url}
                              </span>
                              <ExternalLink className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Document Analyzer Interface (archived from visible UI) */}
            {SHOW_ARCHIVED_AI_TOOLS && activeTool === 'DOCS' && config.documentAnalyzerEnabled && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                <form
                  onSubmit={handleAnalyzeDoc}
                  className="lg:col-span-5 bg-[var(--sheet)] border border-[var(--rule)] p-5 sm:p-6 space-y-4"
                >
                  <p className="text-[12.5px] text-[var(--muted)] m-0 leading-relaxed">
                    Upload your own PDF, Word (.docx), Excel (.xlsx / .csv), or PowerPoint (.pptx) files to summarize key points, extract tables, or ask document-grounded questions. Files are isolated to your account.
                  </p>

                  {!user && (
                    <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] flex items-center justify-between gap-3">
                      <span className="text-[12px] text-[var(--muted)]">
                        Sign in required for private file storage.
                      </span>
                      <button
                        type="button"
                        onClick={onRequestLogin}
                        className="h-7 px-3 bg-[var(--ink)] text-[var(--paper)] border-0 lbl text-[9px] cursor-pointer"
                      >
                        Sign In
                      </button>
                    </div>
                  )}

                  <label className="block p-4 bg-[var(--paper)] border border-dashed border-[var(--rule)] cursor-pointer hover:border-[var(--cobalt)] transition-colors">
                    <span className="lbl text-[9.5px] text-[var(--ink)] flex items-center gap-2">
                      <Upload className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0" />
                      <span className="truncate">
                        {docFile ? docFile.name : 'Choose PDF, DOCX, XLSX, CSV or PPTX (Max 15 MB)'}
                      </span>
                    </span>
                    <input
                      type="file"
                      accept=".pdf,.docx,.doc,.xlsx,.xls,.csv,.pptx,.ppt,.txt"
                      onChange={(e) => {
                        setDocFile(e.target.files?.[0] || null);
                        setDocError(null);
                      }}
                      className="sr-only"
                    />
                  </label>

                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['summary', 'Summary & Key Points'],
                        ['tables', 'Extract Tables'],
                        ['qa', 'Ask Question'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDocMode(m)}
                        className={`h-8 px-2 border lbl text-[9px] cursor-pointer ${
                          docMode === m
                            ? 'bg-[var(--cobalt)] text-white border-[var(--cobalt)]'
                            : 'bg-[var(--paper)] text-[var(--ink)] border-[var(--rule-soft)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {docMode === 'qa' && (
                    <input
                      type="text"
                      value={docQuestion}
                      onChange={(e) => setDocQuestion(e.target.value)}
                      placeholder="Ask a specific question about your uploaded document..."
                      aria-label="Document question"
                      className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                    />
                  )}

                  {docError && (
                    <div
                      role="alert"
                      className="p-3 bg-[var(--paper)] border border-[var(--vermilion)]/45 text-[12.5px] text-[var(--vermilion)]"
                    >
                      {docError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={docLoading}
                    className="w-full h-10 bg-[var(--ink)] text-[var(--paper)] border-0 lbl text-[10px] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--cobalt)] transition-colors disabled:opacity-60"
                  >
                    {docLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5" />
                    )}
                    <span>{docLoading ? 'Analyzing Document...' : 'Analyze Document'}</span>
                  </button>
                </form>

                <div className="lg:col-span-7 space-y-4">
                  {selectedDoc ? (
                    <div className="bg-[var(--sheet)] border border-[var(--rule)] p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--rule-soft)]">
                        <div>
                          <span className="lbl text-[9px] text-[var(--cobalt)]">{selectedDoc.file_type}</span>
                          <h4 className="font-serif-editorial text-2xl m-0">{selectedDoc.file_name}</h4>
                        </div>
                        <button
                          type="button"
                          disabled={deletingDocId === selectedDoc.id}
                          onClick={() => void handleDeleteDoc(selectedDoc.id)}
                          className="h-8 px-3 bg-transparent border border-[var(--rule-soft)] text-[var(--vermilion)] lbl text-[9px] inline-flex items-center gap-1 cursor-pointer hover:border-[var(--vermilion)] disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{deletingDocId === selectedDoc.id ? 'Deleting...' : 'Delete'}</span>
                        </button>
                      </div>

                      <div>
                        <div className="lbl text-[9.5px] text-[var(--muted)] mb-1">Structured Summary</div>
                        <p className="text-[13.5px] leading-relaxed text-[var(--ink)] whitespace-pre-line m-0">
                          {selectedDoc.result_summary}
                        </p>
                      </div>

                      {selectedDoc.key_points?.length > 0 && (
                        <div>
                          <div className="lbl text-[9.5px] text-[var(--muted)] mb-2">Key Takeaways</div>
                          <ul className="m-0 pl-5 space-y-1 text-[13px] text-[var(--ink)]">
                            {selectedDoc.key_points.map((kp, i) => (
                              <li key={i}>{kp}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {selectedDoc.extracted_tables?.length > 0 && (
                        <div className="overflow-x-auto border border-[var(--rule-soft)]">
                          <table className="w-full text-left border-collapse text-[12px] tabular-nums">
                            <tbody>
                              {selectedDoc.extracted_tables.slice(0, 20).map((row, rIdx) => (
                                <tr
                                  key={rIdx}
                                  className={
                                    rIdx === 0
                                      ? 'bg-[var(--paper)] font-medium'
                                      : 'border-t border-[var(--rule-soft)]'
                                  }
                                >
                                  {row.map((cell, cIdx) => (
                                    <td
                                      key={cIdx}
                                      className="px-2.5 py-1.5 border-r border-[var(--rule-soft)] last:border-r-0"
                                    >
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-8 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] text-[var(--muted)]">
                      Upload a document on the left to inspect its structured summary, key points, and extracted tables here.
                    </div>
                  )}

                  {documents.length > 0 && (
                    <div className="bg-[var(--sheet)] border border-[var(--rule-soft)] p-4 space-y-2">
                      <div className="lbl text-[9.5px] text-[var(--muted)]">
                        Your Private Document History ({documents.length})
                      </div>
                      <div className="divide-y divide-[var(--rule-soft)]">
                        {documents.slice(0, 6).map((doc) => (
                          <div key={doc.id} className="py-2 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedDoc(doc)}
                              className="text-left bg-transparent border-0 p-0 cursor-pointer flex-1 min-w-0"
                            >
                              <div className="text-[13px] font-medium truncate text-[var(--ink)]">
                                {doc.file_name}
                              </div>
                              <div className="lbl text-[8.5px] text-[var(--muted)]">
                                {doc.file_type} · {new Date(doc.created_at).toLocaleDateString()}
                              </div>
                            </button>
                            <button
                              type="button"
                              disabled={deletingDocId === doc.id}
                              onClick={() => void handleDeleteDoc(doc.id)}
                              aria-label={`Delete ${doc.file_name}`}
                              className="p-1.5 bg-transparent border-0 text-[var(--muted)] hover:text-[var(--vermilion)] cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Text-to-Audio Interface (Speech-to-Text kept archived in code) */}
            {activeTool === 'AUDIO' && config.audioTranscriptionEnabled && (
              <div className="space-y-6">
                {SHOW_ARCHIVED_AI_TOOLS && (
                <div className="inline-flex border border-[var(--rule)] bg-[var(--sheet)] p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setAudioStudioTab('STT')}
                    className={`h-8 px-4 border-0 lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      audioStudioTab === 'STT'
                        ? 'bg-[var(--ink)] text-[var(--paper)]'
                        : 'bg-transparent text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>Audio to Text</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAudioStudioTab('TTS')}
                    className={`h-8 px-4 border-0 lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      audioStudioTab === 'TTS'
                        ? 'bg-[var(--ink)] text-[var(--paper)]'
                        : 'bg-transparent text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Text to Audio</span>
                  </button>
                </div>
                )}

                {SHOW_ARCHIVED_AI_TOOLS && audioStudioTab === 'STT' ? (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                    <form
                      onSubmit={handleTranscribeAudio}
                      className="lg:col-span-5 bg-[var(--sheet)] border border-[var(--rule)] p-5 sm:p-6 space-y-4"
                    >
                      <p className="text-[12.5px] text-[var(--muted)] m-0 leading-relaxed">
                        Upload lectures, voice memos, or interviews (.mp3, .wav, .m4a, .ogg, .webm, .aac, .flac) for speech-to-text transcripts via AuraX AI Speech Transcription.
                      </p>

                      {!user && (
                        <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] flex items-center justify-between gap-3">
                          <span className="text-[12px] text-[var(--muted)]">
                            Sign in required for Audio Studio.
                          </span>
                          <button
                            type="button"
                            onClick={onRequestLogin}
                            className="h-7 px-3 bg-[var(--ink)] text-[var(--paper)] border-0 lbl text-[9px] cursor-pointer"
                          >
                            Sign In
                          </button>
                        </div>
                      )}

                      <label className="block p-4 bg-[var(--paper)] border border-dashed border-[var(--rule)] cursor-pointer hover:border-[var(--cobalt)] transition-colors">
                        <span className="lbl text-[9.5px] text-[var(--ink)] flex items-center gap-2">
                          <Upload className="w-3.5 h-3.5 text-[var(--cobalt)] shrink-0" />
                          <span className="truncate">
                            {audioFile
                              ? audioFile.name
                              : 'Choose Audio File (.mp3, .wav, .m4a, .ogg, .webm · Max 15 MB)'}
                          </span>
                        </span>
                        <input
                          type="file"
                          accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac,.flac"
                          onChange={(e) => {
                            setAudioFile(e.target.files?.[0] || null);
                            setAudioError(null);
                          }}
                          className="sr-only"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="lbl text-[9.5px] text-[var(--muted)]">Spoken Language (Optional)</span>
                        <select
                          value={audioLang}
                          onChange={(e) => setAudioLang(e.target.value)}
                          className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                        >
                          <option value="auto">Auto-detect Language</option>
                          {TTS_SUPPORTED_LANGUAGES.map((lang) => (
                            <option key={lang} value={lang}>
                              {lang}
                            </option>
                          ))}
                        </select>
                      </label>

                      {audioError && (
                        <div
                          role="alert"
                          className="p-3 bg-[var(--paper)] border border-[var(--vermilion)]/45 text-[12.5px] text-[var(--vermilion)]"
                        >
                          {audioError}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={audioLoading}
                        className="w-full h-10 bg-[var(--ink)] text-[var(--paper)] border-0 lbl text-[10px] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--cobalt)] transition-colors disabled:opacity-60"
                      >
                        {audioLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Headphones className="w-3.5 h-3.5" />
                        )}
                        <span>{audioLoading ? 'Transcribing Audio...' : 'Transcribe Audio'}</span>
                      </button>
                    </form>

                    <div className="lg:col-span-7 space-y-4">
                      {selectedTranscript ? (
                        <div className="bg-[var(--sheet)] border border-[var(--rule)] p-6 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--rule-soft)]">
                            <div>
                              <span className="lbl text-[9px] text-[var(--cobalt)]">
                                Language: {selectedTranscript.language}
                              </span>
                              <h4 className="font-serif-editorial text-2xl m-0">
                                {selectedTranscript.file_name}
                              </h4>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(selectedTranscript.transcript_text);
                                  onNotify?.('Transcript copied to clipboard.');
                                }}
                                className="h-8 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] lbl text-[9px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => downloadTranscriptTxt(selectedTranscript)}
                                className="h-8 px-3 bg-[var(--ink)] text-[var(--paper)] border-0 lbl text-[9px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                <span>TXT</span>
                              </button>
                              <button
                                type="button"
                                disabled={deletingTranscriptId === selectedTranscript.id}
                                onClick={() => void handleDeleteTranscript(selectedTranscript.id)}
                                className="h-8 px-3 bg-transparent border border-[var(--rule-soft)] text-[var(--vermilion)] lbl text-[9px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>
                                  {deletingTranscriptId === selectedTranscript.id ? 'Deleting...' : 'Delete'}
                                </span>
                              </button>
                            </div>
                          </div>
                          <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13.5px] leading-relaxed text-[var(--ink)] whitespace-pre-line max-h-96 overflow-y-auto">
                            {selectedTranscript.transcript_text}
                          </div>
                        </div>
                      ) : (
                        <div className="p-8 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] text-[var(--muted)]">
                          Upload an audio recording on the left to generate and archive a copyable transcript.
                        </div>
                      )}

                      {transcripts.length > 0 && (
                        <div className="bg-[var(--sheet)] border border-[var(--rule-soft)] p-4 space-y-2">
                          <div className="lbl text-[9.5px] text-[var(--muted)]">
                            Saved Private Transcripts ({transcripts.length})
                          </div>
                          <div className="divide-y divide-[var(--rule-soft)]">
                            {transcripts.slice(0, 6).map((tr) => (
                              <div key={tr.id} className="py-2 flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => setSelectedTranscript(tr)}
                                  className="text-left bg-transparent border-0 p-0 cursor-pointer flex-1 min-w-0"
                                >
                                  <div className="text-[13px] font-medium truncate text-[var(--ink)]">
                                    {tr.file_name}
                                  </div>
                                  <div className="lbl text-[8.5px] text-[var(--muted)]">
                                    {tr.language} · {new Date(tr.created_at).toLocaleDateString()}
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingTranscriptId === tr.id}
                                  onClick={() => void handleDeleteTranscript(tr.id)}
                                  aria-label={`Delete ${tr.file_name}`}
                                  className="p-1.5 bg-transparent border-0 text-[var(--muted)] hover:text-[var(--vermilion)] cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                    <form
                      onSubmit={handleGenerateSpeech}
                      className="lg:col-span-6 bg-[var(--sheet)] border border-[var(--rule)] p-5 sm:p-6 space-y-4"
                    >
                      <p className="text-[12.5px] text-[var(--muted)] m-0 leading-relaxed">
                        Convert notes, scripts, or study summaries into natural studio speech using AuraX AI Text-to-Audio. Generated audio stays strictly in your current browser session.
                      </p>

                      {!user && (
                        <div className="p-3 bg-[var(--paper)] border border-[var(--rule-soft)] flex items-center justify-between gap-3">
                          <span className="text-[12px] text-[var(--muted)]">
                            Sign in required to generate voice audio.
                          </span>
                          <button
                            type="button"
                            onClick={onRequestLogin}
                            className="h-7 px-3 bg-[var(--ink)] text-[var(--paper)] border-0 lbl text-[9px] cursor-pointer"
                          >
                            Sign In
                          </button>
                        </div>
                      )}

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label htmlFor="tts-input-text" className="lbl text-[9.5px] text-[var(--muted)]">
                            Script or Text to Narrate
                          </label>
                          <span className="lbl text-[9px] text-[var(--muted)] tabular-nums">
                            {ttsText.length} / 2500
                          </span>
                        </div>
                        <textarea
                          id="tts-input-text"
                          rows={5}
                          maxLength={2500}
                          value={ttsText}
                          onChange={(e) => {
                            setTtsText(e.target.value);
                            if (ttsError) setTtsError(null);
                          }}
                          placeholder="Enter or paste the text you want narrated..."
                          className="w-full p-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13.5px] text-[var(--ink)] leading-relaxed focus:border-[var(--cobalt)] focus:outline-none resize-y"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="lbl text-[9.5px] text-[var(--muted)]">AI Voice</span>
                          <select
                            value={ttsVoice}
                            onChange={(e) => setTtsVoice(e.target.value as TtsVoiceOption['id'])}
                            className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                          >
                            {TTS_SUPPORTED_VOICES.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label} — {v.tone}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block space-y-1">
                          <span className="lbl text-[9.5px] text-[var(--muted)]">Language</span>
                          <select
                            value={ttsLanguage}
                            onChange={(e) => setTtsLanguage(e.target.value as TtsLanguage)}
                            className="w-full h-10 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[13px] focus:border-[var(--cobalt)] focus:outline-none"
                          >
                            {TTS_SUPPORTED_LANGUAGES.map((lang) => (
                              <option key={lang} value={lang}>
                                {lang}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      {ttsError && (
                        <div
                          role="alert"
                          className="p-3 bg-[var(--paper)] border border-[var(--vermilion)]/45 text-[12.5px] text-[var(--vermilion)]"
                        >
                          {ttsError}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={ttsLoading}
                        className="w-full h-10 bg-[var(--ink)] text-[var(--paper)] border-0 lbl text-[10px] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--cobalt)] transition-colors disabled:opacity-60"
                      >
                        {ttsLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                        <span>{ttsLoading ? 'Generating Audio...' : 'Generate Audio'}</span>
                      </button>
                    </form>

                    <div className="lg:col-span-6 space-y-4">
                      {ttsResult ? (
                        <div className="bg-[var(--sheet)] border border-[var(--rule)] p-6 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--rule-soft)]">
                            <div>
                              <span className="lbl text-[9px] text-[var(--cobalt)]">
                                Voice: {ttsResult.voice} · {ttsResult.language}
                              </span>
                              <h4 className="font-serif-editorial text-2xl m-0">Generated Studio Audio</h4>
                            </div>
                            <button
                              type="button"
                              onClick={downloadGeneratedSpeech}
                              className="h-8 px-3.5 bg-[var(--ink)] text-[var(--paper)] border-0 lbl text-[9px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)]"
                            >
                              <Download className="w-3 h-3" />
                              <span>Download WAV</span>
                            </button>
                          </div>

                          <audio
                            controls
                            src={ttsResult.audioUrl}
                            className="w-full"
                            aria-label="Generated AI voice preview"
                          />

                          <p className="text-[11.5px] text-[var(--muted)] m-0">
                            Format: 24 kHz mono WAV · AuraX AI Voice. Audio is generated per request and is never stored publicly.
                          </p>
                        </div>
                      ) : (
                        <div className="p-8 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[13px] text-[var(--muted)]">
                          Paste your text on the left, pick a voice and language, and click Generate Audio to preview and download a high-clarity WAV recording.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Coming Soon Showcase */}
        <RevealBlock>
          <div className="bg-[#1B1916] border border-[#D8B66B]/30 px-6 py-7 sm:px-8 sm:py-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="lbl text-[9.5px] text-[#D8B66B] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>AuraX AI Roadmap</span>
              </div>
              <h3 className="font-serif-editorial text-2xl sm:text-3xl text-[#F4EFE4] m-0 leading-tight">
                More AI Tools Coming Soon
              </h3>
              <p className="text-[13.5px] leading-relaxed text-[#C8C0B0] m-0">
                More intelligent tools are on their way. Stay tuned for what&apos;s next.
              </p>
            </div>
            <div className="lbl text-[9.5px] text-[#E7C983] border border-[#D8B66B]/35 bg-[#100F0D] px-3.5 py-2 self-start md:self-center shrink-0">
              In Active Development
            </div>
          </div>
        </RevealBlock>
      </div>
    </section>
  );
};
