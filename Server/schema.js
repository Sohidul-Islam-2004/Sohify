const mongoose = require("mongoose");

/* ============================================================
   All app data lives in MongoDB.
   All files (audio, covers, avatars) live in Supabase Storage;
   MongoDB only stores their public URLs.
   ============================================================ */

const userSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        email: { type: String, required: true, unique: true, lowercase: true, trim: true },
        password: { type: String, required: true, minlength: 8 }, // bcrypt hash
        isAdmin: { type: Boolean, default: false },
        isArtist: { type: Boolean, default: false },
        accountStatus: { type: String, enum: ["active", "suspended", "blocked"], default: "active" },
        statusReason: { type: String, default: "", trim: true },
        suspendedUntil: { type: Date, default: null },
        statusUpdatedAt: { type: Date, default: null },
        isEmailVerified: { type: Boolean, default: true },
        termsAccepted: { type: Boolean, default: false },
        termsAcceptedAt: { type: Date },
        avatarUrl: { type: String, default: "" },                 // Supabase URL
        likedSongs: [{ type: mongoose.Schema.Types.ObjectId, ref: "Song" }],
        recentSongs: [{ type: mongoose.Schema.Types.ObjectId, ref: "Song" }],
        localSong: [{ type: mongoose.Schema.Types.ObjectId, ref: "Song" }],
        playlists: [{ type: mongoose.Schema.Types.ObjectId, ref: "Playlist" }]
    },
    { timestamps: true }
);

const playlistSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        description: { type: String, default: "", trim: true },
        isPrivate: { type: Boolean, default: true },
        coverUrl: { type: String, default: "" },
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        songs: [{ type: mongoose.Schema.Types.ObjectId, ref: "Song" }]
    },
    { timestamps: true }
);

const songSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true },
        artist: { type: String, required: true, trim: true },
        album: { type: String, default: "", trim: true },
        duration: { type: String, default: "--:--" },             // "m:ss"
        audioUrl: { type: String, required: true },               // Supabase URL
        coverUrl: { type: String, default: "" },                  // Supabase URL
        uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        isPrivate: { type: Boolean, default: false },
        verificationStatus: { type: String, enum: ["approved", "pending", "rejected"], default: "approved" },
        rejectionReason: { type: String, default: "", trim: true },
        reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        reviewedAt: { type: Date, default: null }
    },
    { timestamps: true }
);

const emailVerificationSchema = new mongoose.Schema(
    {
        email: { type: String, required: true, unique: true, lowercase: true, trim: true },
        code: { type: String, required: true },
        fullName: { type: String, required: true, trim: true },
        password: { type: String, required: true }, // bcrypt hashed
        termsAccepted: { type: Boolean, default: false },
        termsAcceptedAt: { type: Date },
        attempts: { type: Number, default: 0 },
        createdAt: { type: Date, default: Date.now, expires: 900 } // TTL index: expires in 15 minutes
    },
    { timestamps: true }
);

const passwordResetSchema = new mongoose.Schema(
    {
        email: { type: String, required: true, unique: true, lowercase: true, trim: true },
        code: { type: String, required: true },
        attempts: { type: Number, default: 0 },
        verified: { type: Boolean, default: false },
        resetToken: { type: String, default: "" },
        lastSentAt: { type: Date, default: Date.now },
        createdAt: { type: Date, default: Date.now, expires: 900 } // TTL index: expires in 15 minutes
    },
    { timestamps: true }
);

module.exports = {
    userSchema,
    songSchema,
    playlistSchema,
    emailVerificationSchema,
    passwordResetSchema
};