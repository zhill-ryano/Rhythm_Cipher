pragma solidity ^0.8.24;
import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract RhythmCipherFHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    error NotOwner();
    error NotProvider();
    error Paused();
    error InvalidState();
    error RateLimited();
    error BatchClosed();
    error BatchNotOpen();
    error InvalidBatch();
    error StaleWrite();
    error InvalidRequest();
    error NotTrustedRelayer();

    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event Paused();
    event Unpaused();
    event CooldownUpdated(uint256 newCooldown);
    event BatchOpened(uint256 indexed batchId);
    event BatchClosed(uint256 indexed batchId);
    event EncryptedNoteSubmitted(address indexed player, uint256 indexed batchId, bytes32 encryptedNote);
    event DecryptionRequested(uint256 indexed requestId, uint256 indexed batchId);
    event DecryptionCompleted(uint256 indexed requestId, uint256 indexed batchId, uint256 totalScore);

    bool public paused;
    uint256 public cooldownSeconds;
    uint256 public currentBatchId;
    uint256 public constant MIN_INTERVAL = 5 seconds;
    mapping(address => uint256) public lastActionAt;
    mapping(address => bool) public isProvider;
    mapping(uint256 => Batch) public batches;
    mapping(uint256 => DecryptionContext) public decryptionContexts;
    mapping(address => bool) public trustedRelayers;

    struct EncryptedNote {
        euint32 encryptedType;
        euint32 encryptedPosition;
        uint256 timestamp;
    }

    struct Batch {
        uint256 id;
        bool isOpen;
        uint256 version;
        euint32 totalEncryptedScore;
        uint256 noteCount;
        mapping(uint256 => EncryptedNote) notes;
    }

    struct DecryptionContext {
        uint256 batchId;
        uint256 modelId;
        uint256 version;
        bytes32 stateHash;
        bool processed;
        address requester;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!isProvider[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert Paused();
        _;
    }

    modifier checkCooldown() {
        if (block.timestamp < lastActionAt[msg.sender] + cooldownSeconds) {
            revert RateLimited();
        }
        lastActionAt[msg.sender] = block.timestamp;
        _;
    }

    constructor() {
        owner = msg.sender;
        cooldownSeconds = 10;
        trustedRelayers[msg.sender] = true;
    }

    function pause() external onlyOwner {
        paused = true;
        emit Paused();
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused();
    }

    function setCooldown(uint256 newCooldown) external onlyOwner {
        require(newCooldown >= MIN_INTERVAL, "Cooldown too low");
        cooldownSeconds = newCooldown;
        emit CooldownUpdated(newCooldown);
    }

    function addProvider(address provider) external onlyOwner {
        isProvider[provider] = true;
        emit ProviderAdded(provider);
    }

    function removeProvider(address provider) external onlyOwner {
        isProvider[provider] = false;
        emit ProviderRemoved(provider);
    }

    function addTrustedRelayer(address relayer) external onlyOwner {
        trustedRelayers[relayer] = true;
    }

    function removeTrustedRelayer(address relayer) external onlyOwner {
        trustedRelayers[relayer] = false;
    }

    function openBatch() external onlyProvider whenNotPaused checkCooldown {
        currentBatchId++;
        Batch storage batch = batches[currentBatchId];
        batch.id = currentBatchId;
        batch.isOpen = true;
        batch.version = 0;
        batch.totalEncryptedScore = FHE.asEuint32(0);
        batch.noteCount = 0;
        emit BatchOpened(currentBatchId);
    }

    function closeBatch(uint256 batchId) external onlyProvider whenNotPaused {
        if (batchId != currentBatchId) revert InvalidBatch();
        Batch storage batch = batches[batchId];
        if (!batch.isOpen) revert BatchClosed();
        batch.isOpen = false;
        emit BatchClosed(batchId);
    }

    function submitEncryptedNote(
        uint256 batchId,
        euint32 encryptedType,
        euint32 encryptedPosition
    ) external onlyProvider whenNotPaused checkCooldown {
        if (batchId != currentBatchId) revert InvalidBatch();
        Batch storage batch = batches[batchId];
        if (!batch.isOpen) revert BatchClosed();
        uint256 noteId = batch.noteCount;
        EncryptedNote storage note = batch.notes[noteId];
        note.encryptedType = encryptedType;
        note.encryptedPosition = encryptedPosition;
        note.timestamp = block.timestamp;
        batch.noteCount++;
        emit EncryptedNoteSubmitted(msg.sender, batchId, FHE.toBytes32(encryptedType));
    }

    function requestBatchScoreDecryption(uint256 batchId) external whenNotPaused checkCooldown {
        if (batchId != currentBatchId) revert InvalidBatch();
        Batch storage batch = batches[batchId];
        if (batch.isOpen) revert BatchNotOpen();
        if (batch.noteCount == 0) revert InvalidState();
        _initIfNeeded(batch.totalEncryptedScore);
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(batch.totalEncryptedScore);
        bytes32 stateHash = _hashCiphertexts(cts);
        uint256 requestId = FHE.requestDecryption(cts, this.onScoreDecrypted.selector);
        decryptionContexts[requestId] = DecryptionContext({
            batchId: batchId,
            modelId: getModelId(),
            version: batch.version,
            stateHash: stateHash,
            processed: false,
            requester: msg.sender
        });
        emit DecryptionRequested(requestId, batchId);
    }

    function onScoreDecrypted(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        if (!trustedRelayers[msg.sender]) revert NotTrustedRelayer();
        DecryptionContext storage ctx = decryptionContexts[requestId];
        if (ctx.processed) revert InvalidRequest();
        Batch storage batch = batches[ctx.batchId];
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(batch.totalEncryptedScore);
        bytes32 currHash = _hashCiphertexts(cts);
        if (currHash != ctx.stateHash) revert InvalidState();
        FHE.checkSignatures(requestId, cleartexts, proof);
        uint256 totalScore = abi.decode(cleartexts, (uint256));
        ctx.processed = true;
        emit DecryptionCompleted(requestId, ctx.batchId, totalScore);
    }

    function _hashCiphertexts(bytes32[] memory cts) internal pure returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _initIfNeeded(euint32 x) internal {
        if (!FHE.isInitialized(x)) {
            x = FHE.asEuint32(0);
        }
    }

    function _requireInitialized(euint32 x, string memory tag) internal pure {
        if (!FHE.isInitialized(x)) {
            revert(string(abi.encodePacked(tag, " not initialized")));
        }
    }
}