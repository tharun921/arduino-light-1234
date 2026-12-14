const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const compiler = require('./compiler/ArduinoCompiler');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use('/api/tutor', require('./routes/tutor'));
app.use(express.json({ limit: '50mb' })); // Allow large circuit data

// MongoDB Connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/arduino-lab';

mongoose.connect(MONGODB_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
})
    .then(() => console.log('✅ Connected to MongoDB'))
    .catch((err) => console.error('❌ MongoDB connection error:', err));


// Project Schema
const ProjectSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        trim: true
    },
    components: {
        type: Array,
        required: true,
        default: []
    },
    wires: {
        type: Array,
        required: true,
        default: []
    },
    code: {
        type: String,
        default: ''
    }
}, {
    timestamps: true  // Adds createdAt and updatedAt
});

const Project = mongoose.model('Project', ProjectSchema);

// ============== API ROUTES ==============

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'OK', message: 'Backend server is running' });
});

// GET all projects
app.get('/api/projects', async (req, res) => {
    try {
        const projects = await Project.find()
            .select('_id name description createdAt updatedAt')
            .sort({ updatedAt: -1 });

        res.json({
            success: true,
            projects
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch projects',
            error: error.message
        });
    }
});

// GET single project by ID
app.get('/api/projects/:id', async (req, res) => {
    try {
        const project = await Project.findById(req.params.id);

        if (!project) {
            return res.status(404).json({
                success: false,
                message: 'Project not found'
            });
        }

        res.json({
            success: true,
            project
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch project',
            error: error.message
        });
    }
});

// POST new project (Save)
app.post('/api/projects', async (req, res) => {
    try {
        const { name, description, components, wires, code } = req.body;

        // Validation
        if (!name || !components) {
            return res.status(400).json({
                success: false,
                message: 'Name and components are required'
            });
        }

        const project = new Project({
            name,
            description,
            components,
            wires: wires || [],
            code: code || ''
        });

        await project.save();

        res.status(201).json({
            success: true,
            message: 'Project saved successfully',
            projectId: project._id,
            project
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to save project',
            error: error.message
        });
    }
});

// PUT update project
app.put('/api/projects/:id', async (req, res) => {
    try {
        const { name, description, components, wires, code } = req.body;

        const project = await Project.findByIdAndUpdate(
            req.params.id,
            { name, description, components, wires, code },
            { new: true, runValidators: true }
        );

        if (!project) {
            return res.status(404).json({
                success: false,
                message: 'Project not found'
            });
        }

        res.json({
            success: true,
            message: 'Project updated successfully',
            project
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to update project',
            error: error.message
        });
    }
});

// ============== ARDUINO COMPILER ROUTES ==============

// GET compiler status - Check if Arduino CLI is available
app.get('/api/compile/check', async (req, res) => {
    try {
        const status = await compiler.checkArduinoCLI();
        res.json({
            success: true,
            ...status
        });
    } catch (error) {
        res.json({
            success: false,
            available: false,
            error: error.message
        });
    }
});

// POST compile Arduino code
app.post('/api/compile', async (req, res) => {
    try {
        const { code, board } = req.body;

        // Validation
        if (!code || typeof code !== 'string') {
            return res.status(400).json({
                success: false,
                error: 'Code is required and must be a string'
            });
        }

        console.log('\n' + '='.repeat(60));
        console.log('📨 Compilation request received');
        console.log('📋 Board:', board || 'arduino:avr:uno');
        console.log('📝 Code length:', code.length, 'characters');
        console.log('='.repeat(60));

        // Compile the code
        const result = await compiler.compileArduinoCode(code, board);

        if (result.success) {
            console.log('✅ Compilation successful - sending response');
            res.json(result);
        } else {
            console.log('❌ Compilation failed - sending errors');
            res.status(400).json(result);
        }
    } catch (error) {
        console.error('💥 Server error during compilation:', error);
        res.status(500).json({
            success: false,
            error: 'Internal server error during compilation',
            message: error.message
        });
    }
});

// Compile ESP32 Arduino firmware and stream the merged flash image to clients
// that support ESP32 firmware upload.
app.post('/api/firmware/esp32', async (req, res) => {
    const { code } = req.body || {};
    if (typeof code !== 'string' || !code.trim()) {
        return res.status(400).json({ success: false, error: 'Write an ESP32 sketch before running the circuit.' });
    }

    try {
        const build = await compiler.compileArduinoCode(code, 'esp32:esp32:esp32');
        if (!build.success) {
            return res.status(400).json({
                success: false,
                stage: 'compile',
                error: build.error || (Array.isArray(build.errors) ? build.errors.join('\n') : 'ESP32 compilation failed.'),
                errors: build.errors || [],
                warnings: build.warnings || [],
            });
        }

        const firmwarePath = build.metadata?.mergedFirmwarePath;
        if (!firmwarePath) {
            return res.status(500).json({ success: false, stage: 'firmware', error: 'The compiler did not provide a merged ESP32 flash image.' });
        }

        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', 'attachment; filename="arduino-light-lab-esp32.bin"');
        res.setHeader('X-Firmware-Size', String(build.metadata.mergedFirmwareSize || 0));
        res.setHeader('X-Board', build.metadata.board || 'esp32:esp32:esp32');
        res.setHeader('X-Build-Warnings', encodeURIComponent(JSON.stringify(build.warnings || [])));
        return res.sendFile(firmwarePath, (error) => {
            if (error && !res.headersSent) {
                console.error('❌ Could not stream ESP32 firmware:', error.message);
                res.status(500).json({ success: false, stage: 'firmware', error: 'Could not stream the compiled ESP32 flash image.' });
            }
        });
    } catch (error) {
        console.error('❌ ESP32 firmware build failed:', error.message);
        return res.status(500).json({ success: false, stage: 'firmware', error: error.message });
    }
});

// ============== LIBRARY MANAGER ROUTES ==============

const libraryRoutes = require('./routes/libraries');
app.use('/api/libraries', libraryRoutes);

// ============== PROJECT MANAGEMENT ==============

// DELETE project

app.delete('/api/projects/:id', async (req, res) => {
    try {
        const project = await Project.findByIdAndDelete(req.params.id);

        if (!project) {
            return res.status(404).json({
                success: false,
                message: 'Project not found'
            });
        }

        res.json({
            success: true,
            message: 'Project deleted successfully'
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to delete project',
            error: error.message
        });
    }
});

// Start server
app.listen(Number(PORT), process.env.LAB_HOST || '127.0.0.1', () => {
    console.log(`🚀 Backend server running on http://localhost:${PORT}`);
    console.log(`📂 MongoDB: ${MONGODB_URI}`);
});
