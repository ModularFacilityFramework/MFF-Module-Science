-- This module's own tables. No migrations, ever - this file is the single
-- source of truth for this module's schema, edited directly (same rule as
-- mff-core's own App_backend/install/schema.sql). Every table MUST be
-- prefixed with module.manifest.json's tablePrefix ("science_").
--
-- Imported by mff-core's own moduleDatabaseProvisioner.js, against this
-- module's own dedicated database (mff_module_<id>) created for it at
-- Install/Update time - see docs/MFF-Core_module-database-provisioning.md.
--
-- No FK to core's setup_users / setup_groups anywhere below on purpose: those
-- tables live in core's own database, not in this module's. User and group ids
-- are plain BIGINTs, resolved through coreApi.listUsers() / listGroups().

-- A project: the unit other modules run their jobs in. One owner (who can hand
-- it over). Access control is at the application level only: see
-- backend/services/access.js. folder_path is where modules write job output;
-- it is only a stored path, this module neither creates the folder nor sets
-- any file permission on it.
CREATE TABLE IF NOT EXISTS science_projects (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  number VARCHAR(20) NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  owner_user_id BIGINT NOT NULL,
  folder_path VARCHAR(1024) NULL,
  archived TINYINT(1) NOT NULL DEFAULT 0,
  -- Shared with every signed-in user at this level; NULL = not. Only the
  -- Project template offers it.
  everyone_access ENUM('read','write') NULL,
  created_by BIGINT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_number (number),
  KEY idx_owner (owner_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The one "Project template" project (backend/services/template.js). The single
-- slot makes its creation happen once.
CREATE TABLE IF NOT EXISTS science_template (
  slot TINYINT NOT NULL PRIMARY KEY,
  project_id BIGINT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_science_template_project FOREIGN KEY (project_id) REFERENCES science_projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Who a project is shared with: a user or a whole group, read or write.
-- Grants add up: the highest one wins (read as a person + write through a
-- group = write). The owner needs no row; administrators and developers
-- always have full access.
CREATE TABLE IF NOT EXISTS science_project_members (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT NOT NULL,
  member_type ENUM('user','group') NOT NULL,
  member_id BIGINT NOT NULL,
  access ENUM('read','write') NOT NULL DEFAULT 'read',
  added_by BIGINT NOT NULL,
  added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_member (project_id, member_type, member_id),
  KEY idx_member (member_type, member_id),
  CONSTRAINT fk_science_members_project FOREIGN KEY (project_id) REFERENCES science_projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Research materials: ligands. (Proteins and complexes are samples with components:
-- the rows of those kinds that were here were moved into science_samples by
-- backend/services/materialMigration.js and are kept, unused.) Each record has
-- one owner and is private or public. Public: other users can find it and link
-- it into their own projects. Private: only usable in projects owned by its
-- owner (others create their own record).
CREATE TABLE IF NOT EXISTS science_materials (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('protein','complex','ligand') NOT NULL,
  name VARCHAR(255) NOT NULL,
  description TEXT NULL,
  sequence MEDIUMTEXT NULL,
  uniprot_id VARCHAR(40) NULL,
  smiles TEXT NULL,
  owner_user_id BIGINT NOT NULL,
  visibility ENUM('private','public') NOT NULL DEFAULT 'private',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_owner (owner_user_id),
  KEY idx_kind_visibility (kind, visibility)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A material added to a project (one record can be in many projects).
CREATE TABLE IF NOT EXISTS science_project_materials (
  project_id BIGINT NOT NULL,
  material_id BIGINT NOT NULL,
  added_by BIGINT NOT NULL,
  added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (project_id, material_id),
  KEY idx_material (material_id),
  CONSTRAINT fk_science_pm_project FOREIGN KEY (project_id) REFERENCES science_projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_science_pm_material FOREIGN KEY (material_id) REFERENCES science_materials(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Every job or object another module records against a project. Modules
-- register these through this module's /external API; module_id is the
-- calling module (taken from core's delegation, never from the request body).
CREATE TABLE IF NOT EXISTS science_project_items (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT NOT NULL,
  module_id VARCHAR(64) NOT NULL,
  item_type VARCHAR(64) NOT NULL,
  item_id VARCHAR(128) NOT NULL,
  title VARCHAR(255) NOT NULL,
  status VARCHAR(64) NULL,
  link VARCHAR(512) NULL,
  created_by BIGINT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_item (project_id, module_id, item_type, item_id),
  KEY idx_project (project_id),
  KEY idx_module_item (module_id, item_type, item_id),
  CONSTRAINT fk_science_items_project FOREIGN KEY (project_id) REFERENCES science_projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A module's old local project brought into Science (backend/services/imports.js):
-- which module made it, from which of its own ids, and for whom. The primary
-- key makes the import safe to repeat.
CREATE TABLE IF NOT EXISTS science_project_imports (
  module_id VARCHAR(64) NOT NULL,
  old_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  owner_user_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL,
  imported_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (module_id, old_id),
  UNIQUE KEY uq_import_project (project_id),
  CONSTRAINT fk_science_imports_project FOREIGN KEY (project_id) REFERENCES science_projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- "Request a project" (backend/services/requests.js). pending_user_id is the
-- requester while the request waits and NULL afterwards; being unique, it
-- allows one waiting request per person.
CREATE TABLE IF NOT EXISTS science_project_requests (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  requester_user_id BIGINT NOT NULL,
  pending_user_id BIGINT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  group_id BIGINT NULL,
  pi_user_id BIGINT NULL,
  status ENUM('pending','approved','declined','cancelled') NOT NULL DEFAULT 'pending',
  decided_by BIGINT NULL,
  decided_at TIMESTAMP NULL DEFAULT NULL,
  decision_note VARCHAR(1000) NULL,
  project_id BIGINT NULL,
  seen_by_requester TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pending (pending_user_id),
  KEY idx_requester (requester_user_id),
  KEY idx_status (status),
  CONSTRAINT fk_science_requests_project FOREIGN KEY (project_id) REFERENCES science_projects(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- What happened to each project, who did it and when (backend/services/projectLog.js):
-- creation, sharing (added, level changed, removed), hand-over, rename, archive,
-- restore, deletion, marking as someone's ALL place. No foreign key on purpose:
-- the rows outlive a deleted project, which is why its number and title are kept here.
CREATE TABLE IF NOT EXISTS science_project_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT NOT NULL,
  project_number VARCHAR(20) NULL,
  project_title VARCHAR(255) NULL,
  actor_user_id BIGINT NOT NULL,
  action VARCHAR(32) NOT NULL,
  target_type VARCHAR(16) NULL,
  target_id BIGINT NULL,
  target_label VARCHAR(255) NULL,
  old_value VARCHAR(255) NULL,
  new_value VARCHAR(255) NULL,
  detail TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_project_time (project_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A person's own place, ALL (backend/services/personal.js): one project per person
-- and one person per project. While marked it cannot be shared, handed over,
-- archived or deleted.
CREATE TABLE IF NOT EXISTS science_personal_projects (
  user_id BIGINT NOT NULL PRIMARY KEY,
  project_id BIGINT NOT NULL,
  marked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_personal_project (project_id),
  CONSTRAINT fk_science_personal_project FOREIGN KEY (project_id) REFERENCES science_projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The sample: the ONE place for sample information for every module (CryoEM now,
-- MX and XChem later), and the health and safety declaration Diamond's UAS asks
-- for. Linked to a Science project, with its PIs and users.
-- project_id is NULL once its project is deleted: the sample is kept and then
-- seen by its maker, the people named on it, administrators and developers.
-- Its components (protein, DNA, RNA) are in science_sample_components.
CREATE TABLE IF NOT EXISTS science_samples (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT NULL,
  sample_name VARCHAR(100) NOT NULL,
  sample_function VARCHAR(255) NULL,
  source_organism VARCHAR(255) NULL,
  expression_organism VARCHAR(255) NULL,
  created_by BIGINT NOT NULL,
  updated_by BIGINT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- The sample's own data (from CryoEM's sample).
  buffer TEXT NULL,
  ph VARCHAR(32) NULL,
  quantity VARCHAR(100) NULL,
  concentration VARCHAR(100) NULL,
  leftover VARCHAR(255) NULL,
  quantity_unit VARCHAR(32) NULL,
  concentration_unit VARCHAR(32) NULL,
  leftover_notes TEXT NULL,
  tundra_expectation TEXT NULL,
  scientific_question TEXT NULL,
  -- Possible symmetry (for cryo-EM), e.g. C1, C2, D3, T, O, I; and notes on the construct.
  symmetry VARCHAR(32) NULL,
  assembly_size_angstrom VARCHAR(32) NULL,
  nomenclature_override VARCHAR(255) NULL,
  construct_notes TEXT NULL,
  -- Safety: what UAS's sample ERA asks.
  hazard_biological TINYINT(1) NOT NULL DEFAULT 0,
  hazard_chemical TINYINT(1) NOT NULL DEFAULT 0,
  hazard_radiological TINYINT(1) NOT NULL DEFAULT 0,
  hazard_none TINYINT(1) NOT NULL DEFAULT 0,
  immediate_source_organism VARCHAR(255) NULL,
  sample_type VARCHAR(64) NULL,
  holder VARCHAR(128) NULL,
  schedule5 TINYINT(1) NOT NULL DEFAULT 0,
  genetically_modified TINYINT(1) NOT NULL DEFAULT 0,
  human_cells TINYINT(1) NOT NULL DEFAULT 0,
  hazard_group VARCHAR(16) NULL,
  specific_hazards TEXT NULL,
  containment_level VARCHAR(16) NULL,
  control_measures TEXT NULL,
  -- Public: everyone with the page can see it (read only). Private: the people who can see its project, and those named on it.
  visibility ENUM('private','public') NOT NULL DEFAULT 'private',
  KEY idx_sample_project (project_id),
  CONSTRAINT fk_science_samples_project FOREIGN KEY (project_id) REFERENCES science_projects(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- What a sample is made of: a protein, DNA or RNA, each with its name, function,
-- sequence, mass (kDa) and copies (copies give the biological unit as a number
-- of mers). A protein also keeps its homology model: found online (AlphaFold DB
-- by UniProt id) or calculated by ABCFold; the model file itself is model_data
-- (mmCIF or PDB text) and is never sent with the lists.
CREATE TABLE IF NOT EXISTS science_sample_components (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  sample_id BIGINT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  kind ENUM('protein','dna','rna') NOT NULL,
  name VARCHAR(255) NOT NULL,
  component_function VARCHAR(255) NULL,
  sequence MEDIUMTEXT NULL,
  uniprot_id VARCHAR(40) NULL,
  kda DECIMAL(12,3) NULL,
  copies INT NOT NULL DEFAULT 1,
  model_source VARCHAR(16) NULL,
  model_label VARCHAR(255) NULL,
  model_format VARCHAR(8) NULL,
  model_data LONGTEXT NULL,
  model_at TIMESTAMP NULL DEFAULT NULL,
  model_job VARCHAR(64) NULL,
  model_job_project BIGINT NULL,
  model_status VARCHAR(16) NULL,
  model_error VARCHAR(500) NULL,
  KEY idx_component_sample (sample_id, sort_order),
  CONSTRAINT fk_science_components_sample FOREIGN KEY (sample_id) REFERENCES science_samples(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A module's old local sample brought into Science (backend/services/sampleImports.js):
-- which module made it and its own id. The primary key makes the import safe to repeat.
CREATE TABLE IF NOT EXISTS science_sample_imports (
  module_id VARCHAR(64) NOT NULL,
  old_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  sample_id BIGINT NOT NULL,
  imported_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (module_id, old_id),
  UNIQUE KEY uq_sample_import (sample_id),
  CONSTRAINT fk_science_sample_imports_sample FOREIGN KEY (sample_id) REFERENCES science_samples(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The people named on a sample declaration: role 'pi' or 'user'. Information
-- only: being named lets a person see the declaration, nothing more.
-- user_id is a core user id (no foreign key: core's table).
CREATE TABLE IF NOT EXISTS science_sample_people (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  sample_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  role ENUM('pi','user') NOT NULL,
  UNIQUE KEY uq_sample_person (sample_id, role, user_id),
  KEY idx_sample_person_user (user_id),
  CONSTRAINT fk_science_sample_people_sample FOREIGN KEY (sample_id) REFERENCES science_samples(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
