import { Router, Request, Response } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import { uploadsDir } from '../database/uploads';

const router = Router();

// Ensure uploads directory exists
fs.mkdirSync(uploadsDir, { recursive: true });

const extensions: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/webp': '.webp', 'image/svg+xml': '.svg',
};

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    // The type decides, not the name: JPEG files can also end in .jfif.
    cb(null, uuidv4() + extensions[file.mimetype]);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    if (Object.keys(extensions).includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Use a PNG, JPG, WebP or SVG image.'));
    }
  }
});

// Upload single image
router.post('/', (req, res, next) => upload.single('image')(req, res, (error: unknown) => {
  if (!error) return next();
  const big = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE';
  res.status(400).json({ error: big ? 'The image is larger than 5 MB. Use a smaller one.' : (error as Error).message });
}), (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const fileUrl = `/images/uploads/${req.file.filename}`;
    res.json({
      url: fileUrl,
      filename: req.file.filename,
      originalName: req.file.originalname,
      size: req.file.size
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to upload file' });
  }
});

export default router;
