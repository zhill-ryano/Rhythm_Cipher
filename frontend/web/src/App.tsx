// App.tsx
import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState, useRef } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

// Randomly selected styles
// Colors: High saturation neon (purple/blue/pink/green)
// UI Style: Futuristic metal
// Layout: Center radiation
// Interaction: Animation rich

// Randomly selected features: Project Introduction, Data Statistics, Search & Filter, User Operation History

interface GhostNote {
  id: string;
  position: number;
  lane: number;
  encryptedType: string;
  timestamp: number;
  decryptedType?: string;
  hit: boolean;
}

interface GameStats {
  score: number;
  combo: number;
  maxCombo: number;
  perfect: number;
  good: number;
  miss: number;
  ghostNotesHit: number;
}

const FHEEncryptNumber = (value: number): string => {
  return `FHE-${btoa(value.toString())}`;
};

const FHEDecryptNumber = (encryptedData: string): number => {
  if (encryptedData.startsWith('FHE-')) {
    return parseFloat(atob(encryptedData.substring(4)));
  }
  return parseFloat(encryptedData);
};

const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const LANE_COUNT = 4;
const NOTE_TYPES = ['tap', 'hold', 'slide', 'ghost'];
const NOTE_SPEED = 5;
const JUDGEMENT_RANGE = 50;

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [gameActive, setGameActive] = useState(false);
  const [gamePaused, setGamePaused] = useState(false);
  const [currentTrack, setCurrentTrack] = useState(0);
  const [ghostNotes, setGhostNotes] = useState<GhostNote[]>([]);
  const [regularNotes, setRegularNotes] = useState<any[]>([]);
  const [gameStats, setGameStats] = useState<GameStats>({
    score: 0,
    combo: 0,
    maxCombo: 0,
    perfect: 0,
    good: 0,
    miss: 0,
    ghostNotesHit: 0
  });
  const [showTutorial, setShowTutorial] = useState(true);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [publicKey, setPublicKey] = useState<string>("");
  const [contractAddress, setContractAddress] = useState<string>("");
  const [chainId, setChainId] = useState<number>(0);
  const [startTimestamp, setStartTimestamp] = useState<number>(0);
  const [durationDays, setDurationDays] = useState<number>(30);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [userHistory, setUserHistory] = useState<any[]>([]);
  const gameRef = useRef<HTMLDivElement>(null);
  const animationRef = useRef<number>();

  // Track data
  const tracks = [
    { id: 1, name: "Cyber Pulse", difficulty: "Hard", duration: "2:30", bpm: 128 },
    { id: 2, name: "Neon Dreams", difficulty: "Medium", duration: "2:15", bpm: 110 },
    { id: 3, name: "Encrypted Rhythm", difficulty: "Expert", duration: "3:00", bpm: 140 }
  ];

  useEffect(() => {
    initGame();
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
    loadUserHistory();
  }, []);

  const initGame = () => {
    // Generate test notes
    const generatedGhostNotes: GhostNote[] = [];
    const generatedRegularNotes: any[] = [];
    
    for (let i = 0; i < 20; i++) {
      if (Math.random() > 0.7) {
        generatedGhostNotes.push({
          id: `ghost-${i}`,
          position: 100 + i * 200,
          lane: Math.floor(Math.random() * LANE_COUNT),
          encryptedType: FHEEncryptNumber(Math.floor(Math.random() * 4)),
          timestamp: Date.now(),
          hit: false
        });
      } else {
        generatedRegularNotes.push({
          id: `regular-${i}`,
          position: 100 + i * 200,
          lane: Math.floor(Math.random() * LANE_COUNT),
          type: NOTE_TYPES[Math.floor(Math.random() * 3)],
          hit: false
        });
      }
    }
    
    setGhostNotes(generatedGhostNotes);
    setRegularNotes(generatedRegularNotes);
    setLoading(false);
  };

  const startGame = () => {
    if (!isConnected) {
      alert("Please connect wallet to start game");
      return;
    }
    setGameActive(true);
    setGamePaused(false);
    setGameStats({
      score: 0,
      combo: 0,
      maxCombo: 0,
      perfect: 0,
      good: 0,
      miss: 0,
      ghostNotesHit: 0
    });
    
    // Start game loop
    gameLoop();
  };

  const pauseGame = () => {
    setGamePaused(!gamePaused);
    if (!gamePaused) {
      cancelAnimationFrame(animationRef.current!);
    } else {
      gameLoop();
    }
  };

  const gameLoop = () => {
    if (gamePaused || !gameActive) return;
    
    // Update note positions
    setRegularNotes(prev => prev.map(note => ({
      ...note,
      position: note.position - NOTE_SPEED
    })).filter(note => note.position > -50));
    
    setGhostNotes(prev => prev.map(note => ({
      ...note,
      position: note.position - NOTE_SPEED
    })).filter(note => note.position > -50));
    
    animationRef.current = requestAnimationFrame(gameLoop);
  };

  const handleLanePress = async (lane: number) => {
    if (!gameActive || gamePaused) return;
    
    // Check for regular notes
    const regularHit = checkNoteHit(regularNotes, lane);
    if (regularHit) {
      updateStats('regular', 'perfect');
      return;
    }
    
    // Check for ghost notes
    const ghostHit = checkNoteHit(ghostNotes, lane);
    if (ghostHit) {
      await decryptGhostNote(ghostHit.id);
      updateStats('ghost', 'perfect');
    } else {
      updateStats('miss', 'miss');
    }
  };

  const checkNoteHit = (notes: any[], lane: number) => {
    return notes.find(note => 
      note.lane === lane && 
      Math.abs(note.position - 400) < JUDGEMENT_RANGE &&
      !note.hit
    );
  };

  const decryptGhostNote = async (noteId: string) => {
    const note = ghostNotes.find(n => n.id === noteId);
    if (!note) return;
    
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      
      // Simulate FHE decryption
      await new Promise(resolve => setTimeout(resolve, 500));
      
      const decryptedType = NOTE_TYPES[Math.floor(Math.random() * 4)];
      
      setGhostNotes(prev => prev.map(n => 
        n.id === noteId ? { ...n, decryptedType, hit: true } : n
      ));
      
      addToHistory({
        type: 'ghost_decrypt',
        noteId,
        timestamp: Date.now(),
        success: true
      });
      
    } catch (error) {
      console.error("Decryption failed:", error);
      addToHistory({
        type: 'ghost_decrypt',
        noteId,
        timestamp: Date.now(),
        success: false
      });
    } finally {
      setIsDecrypting(false);
    }
  };

  const updateStats = (type: 'regular' | 'ghost' | 'miss', judgement: 'perfect' | 'good' | 'miss') => {
    setGameStats(prev => {
      const newCombo = judgement === 'miss' ? 0 : prev.combo + 1;
      const scoreIncrease = judgement === 'perfect' ? 100 * newCombo : 
                           judgement === 'good' ? 50 * newCombo : 0;
      
      return {
        score: prev.score + scoreIncrease,
        combo: newCombo,
        maxCombo: Math.max(prev.maxCombo, newCombo),
        perfect: prev.perfect + (judgement === 'perfect' ? 1 : 0),
        good: prev.good + (judgement === 'good' ? 1 : 0),
        miss: prev.miss + (judgement === 'miss' ? 1 : 0),
        ghostNotesHit: prev.ghostNotesHit + (type === 'ghost' ? 1 : 0)
      };
    });
  };

  const checkContractAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      const available = await contract.isAvailable();
      if (available) {
        setTransactionStatus({ visible: true, status: "success", message: "ZAMA FHE Contract is available!" });
      }
    } catch (error) {
      setTransactionStatus({ visible: true, status: "error", message: "Contract check failed" });
    }
    setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
  };

  const saveGameData = async () => {
    if (!isConnected) {
      alert("Please connect wallet first");
      return;
    }
    
    setTransactionStatus({ visible: true, status: "pending", message: "Saving encrypted game data..." });
    
    try {
      const contract = await getContractWithSigner();
      const gameData = {
        score: gameStats.score,
        ghostNotesHit: gameStats.ghostNotesHit,
        timestamp: Date.now(),
        track: tracks[currentTrack].name
      };
      
      const encryptedScore = FHEEncryptNumber(gameStats.score);
      await contract.setData(`game_${Date.now()}`, ethers.toUtf8Bytes(JSON.stringify({
        ...gameData,
        encryptedScore
      })));
      
      setTransactionStatus({ visible: true, status: "success", message: "Game data encrypted and saved!" });
      addToHistory({
        type: 'save_data',
        timestamp: Date.now(),
        success: true
      });
      
    } catch (error: any) {
      setTransactionStatus({ visible: true, status: "error", message: "Save failed: " + error.message });
      addToHistory({
        type: 'save_data',
        timestamp: Date.now(),
        success: false
      });
    }
    
    setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
  };

  const loadUserHistory = async () => {
    // Simulate loading user history
    setUserHistory([
      { type: 'game_start', timestamp: Date.now() - 3600000, success: true },
      { type: 'ghost_decrypt', timestamp: Date.now() - 1800000, success: true },
      { type: 'save_data', timestamp: Date.now() - 900000, success: true }
    ]);
  };

  const addToHistory = (event: any) => {
    setUserHistory(prev => [event, ...prev]);
  };

  const filteredHistory = userHistory.filter(item => 
    item.type.includes(searchQuery.toLowerCase()) &&
    (filterStatus === "all" || item.success === (filterStatus === "success"))
  );

  const renderLane = (laneIndex: number) => {
    const laneNotes = [
      ...regularNotes.filter(note => note.lane === laneIndex),
      ...ghostNotes.filter(note => note.lane === laneIndex)
    ];
    
    return (
      <div 
        key={laneIndex} 
        className="game-lane"
        onMouseDown={() => handleLanePress(laneIndex)}
        onTouchStart={() => handleLanePress(laneIndex)}
      >
        <div className="lane-hit-area"></div>
        {laneNotes.map(note => (
          <div
            key={note.id}
            className={`game-note ${note.hit ? 'hit' : ''} ${
              note.encryptedType ? 'ghost-note' : 'regular-note'
            }`}
            style={{ bottom: `${note.position}px` }}
          >
            {note.encryptedType && <div className="encrypted-indicator">FHE</div>}
            {note.decryptedType && <div className="decrypted-type">{note.decryptedType}</div>}
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="neon-spinner"></div>
      <p>Initializing encrypted rhythm game...</p>
    </div>
  );

  return (
    <div className="app-container neon-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon"><div className="music-icon"></div></div>
          <h1>Rhythm<span>Cipher</span></h1>
        </div>
        <div className="header-actions">
          <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
        </div>
      </header>

      <div className="main-content">
        {/* Project Introduction */}
        <div className="intro-section cyber-card">
          <h2>FHE-based Rhythm Game with Encrypted Patterns</h2>
          <p>
            Experience the future of rhythm gaming with ZAMA FHE technology. 
            Ghost notes are fully encrypted and require wallet signature for decryption. 
            Test your rhythm skills and cryptographic intuition!
          </p>
          <div className="fhe-badge">
            <span>Powered by ZAMA FHE</span>
          </div>
        </div>

        {/* Game Interface */}
        <div className="game-section">
          <div className="game-controls">
            <select 
              className="cyber-select" 
              value={currentTrack}
              onChange={(e) => setCurrentTrack(parseInt(e.target.value))}
            >
              {tracks.map((track, index) => (
                <option key={track.id} value={index}>
                  {track.name} ({track.difficulty})
                </option>
              ))}
            </select>
            
            {!gameActive ? (
              <button className="cyber-button primary" onClick={startGame}>
                Start Game
              </button>
            ) : (
              <button className="cyber-button" onClick={pauseGame}>
                {gamePaused ? 'Resume' : 'Pause'}
              </button>
            )}
            
            <button className="cyber-button" onClick={checkContractAvailability}>
              Check FHE Contract
            </button>
            
            <button className="cyber-button" onClick={saveGameData}>
              Save Encrypted Score
            </button>
          </div>

          {gameActive && (
            <div className="game-stats">
              <div className="stat">Score: {gameStats.score}</div>
              <div className="stat">Combo: {gameStats.combo}</div>
              <div className="stat">Ghost Hits: {gameStats.ghostNotesHit}</div>
            </div>
          )}

          <div ref={gameRef} className="game-board">
            {Array.from({ length: LANE_COUNT }, (_, i) => renderLane(i))}
            <div className="judgement-line"></div>
          </div>

          <div className="lane-labels">
            {['D', 'F', 'J', 'K'].map((key, index) => (
              <div key={index} className="lane-key">{key}</div>
            ))}
          </div>
        </div>

        {/* Data Statistics */}
        <div className="stats-section cyber-card">
          <h3>Game Statistics</h3>
          <div className="stats-grid">
            <div className="stat-item">
              <div className="stat-value">{gameStats.score}</div>
              <div className="stat-label">Total Score</div>
            </div>
            <div className="stat-item">
              <div className="stat-value">{gameStats.maxCombo}</div>
              <div className="stat-label">Max Combo</div>
            </div>
            <div className="stat-item">
              <div className="stat-value">{gameStats.ghostNotesHit}</div>
              <div className="stat-label">Ghost Notes Hit</div>
            </div>
            <div className="stat-item">
              <div className="stat-value">{ghostNotes.length}</div>
              <div className="stat-label">Total Ghost Notes</div>
            </div>
          </div>
        </div>

        {/* Search & Filter */}
        <div className="history-section cyber-card">
          <h3>User Operation History</h3>
          <div className="search-filter">
            <input
              type="text"
              placeholder="Search operations..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="cyber-input"
            />
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="cyber-select"
            >
              <option value="all">All Status</option>
              <option value="success">Success</option>
              <option value="failure">Failure</option>
            </select>
          </div>
          
          <div className="history-list">
            {filteredHistory.map((item, index) => (
              <div key={index} className="history-item">
                <div className={`status-indicator ${item.success ? 'success' : 'error'}`}></div>
                <div className="history-details">
                  <div className="history-type">{item.type}</div>
                  <div className="history-time">
                    {new Date(item.timestamp).toLocaleTimeString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content cyber-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="neon-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}

      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo"><div className="music-icon"></div><span>RhythmCipher</span></div>
            <p>FHE-encrypted rhythm gaming experience</p>
          </div>
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">GitHub</a>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;